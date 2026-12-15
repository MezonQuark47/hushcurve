"use client";
import { create } from "zustand";
import { WalletAccountV6, validateAndParseAddress, walletV6 } from "starknet";
import { CHAIN_ID, STRK } from "@/lib/config";
import { provider } from "@/lib/rpc";

/**
 * starknet.js bundles its own copy of the wallet-standard types, so the wallet type is
 * taken from its signature. Discovery hands us structurally identical objects.
 */
export type StarknetWallet = Parameters<typeof WalletAccountV6.connect>[1];

/**
 * `strk20` is null until probed. Some wallets connect fine but do not implement the
 * STRK20 methods yet; those can still trade on the public route.
 */
type WalletState = {
  wallet: StarknetWallet | null;
  account: WalletAccountV6 | null;
  address: string | null;
  chainId: string | null;
  strk20: boolean | null;
  /** Whether this account has a viewing key registered with the pool. */
  registered: boolean | null;
  strk20Note: string | null;
  pickerOpen: boolean;
  connecting: boolean;
  /** Name of the wallet whose approval window we are waiting on. */
  connectingTo: string | null;
  error: string | null;
  switching: boolean;
  openPicker: () => void;
  closePicker: () => void;
  /** `silent` only picks the wallet back up if it already lets this site in; it never opens a window. */
  connect: (wallet: StarknetWallet, silent?: boolean) => Promise<void>;
  cancelConnect: () => void;
  disconnect: () => void;
  switchToSepolia: () => Promise<void>;
};

const LAST_WALLET = "hushcurve.wallet";
const CONNECT_TIMEOUT_MS = 120_000;

let stopListening: (() => void) | null = null;
// Every connect attempt gets a number; an answer that arrives after the user cancelled
// or started over belongs to an old attempt and is dropped.
let attempt = 0;

function within<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

export const useWallet = create<WalletState>((set, get) => ({
  wallet: null,
  account: null,
  address: null,
  chainId: null,
  strk20: null,
  registered: null,
  strk20Note: null,
  pickerOpen: false,
  connecting: false,
  connectingTo: null,
  switching: false,
  error: null,

  openPicker: () => set({ pickerOpen: true, error: null }),
  closePicker: () => {
    if (get().connecting) get().cancelConnect();
    set({ pickerOpen: false });
  },

  cancelConnect: () => {
    attempt++;
    set({ connecting: false, connectingTo: null });
  },

  connect: async (wallet, silent = false) => {
    const mine = ++attempt;
    const stale = () => mine !== attempt;
    set({ connecting: true, connectingTo: wallet.name, error: null });
    try {
      if (silent) {
        // On page load, only a wallet that still lets this site in is picked back up.
        // Asking any other would pop its approval window at someone who only opened the page.
        const permissions: string[] = await walletV6.getPermissions(wallet).catch(() => []);
        if (stale() || !permissions.includes("accounts")) return;
      }
      const timeout = `${wallet.name} did not answer. Open it from the browser toolbar, unlock it and approve Hushcurve, then try again.`;
      const account = await within(WalletAccountV6.connect(provider(), wallet, undefined, undefined, silent), CONNECT_TIMEOUT_MS, timeout);
      if (stale()) return;
      const accounts = await within(walletV6.requestAccounts(wallet, true), CONNECT_TIMEOUT_MS, timeout);
      if (stale()) return;
      if (!Array.isArray(accounts) || accounts.length === 0) throw new Error("The wallet returned no account.");
      const address = validateAndParseAddress(accounts[0]);
      const chainId = String(await walletV6.requestChainId(wallet));
      if (stale()) return;
      set({ wallet, account, address, chainId, pickerOpen: false });
      try {
        localStorage.setItem(LAST_WALLET, wallet.name);
      } catch {}
      void probeStrk20(account).then((r) => set(r));

      // Follow the wallet when the user flips network or account inside it.
      stopListening?.();
      try {
        stopListening = walletV6.subscribeWalletEvent(wallet, () => void refreshFromWallet());
      } catch {
        stopListening = null;
      }
    } catch (err) {
      if (stale() || silent) return;
      const message = err instanceof Error ? err.message : String(err);
      set({ error: /reject|denied|cancel|abort/i.test(message) ? "The connection was declined in the wallet." : message });
    } finally {
      if (!stale()) set({ connecting: false, connectingTo: null });
    }
  },

  disconnect: () => {
    stopListening?.();
    stopListening = null;
    try {
      localStorage.removeItem(LAST_WALLET);
    } catch {}
    set({ wallet: null, account: null, address: null, chainId: null, strk20: null, registered: null, strk20Note: null });
  },

  switchToSepolia: async () => {
    const { account } = get();
    if (!account) return;
    set({ switching: true, error: null });
    try {
      await account.switchStarknetChain(CHAIN_ID as Parameters<typeof account.switchStarknetChain>[0]);
      await refreshFromWallet();
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    } finally {
      set({ switching: false });
    }
  },
}));

async function refreshFromWallet() {
  const { wallet, account } = useWallet.getState();
  if (!wallet || !account) return;
  try {
    const chainId = String(await walletV6.requestChainId(wallet));
    const accounts = await walletV6.requestAccounts(wallet, true);
    const address = Array.isArray(accounts) && accounts[0] ? validateAndParseAddress(accounts[0]) : useWallet.getState().address;
    useWallet.setState({ chainId, address, registered: null });
    useWallet.setState(await probeStrk20(account));
  } catch {
    // the wallet went away; leave the last known state
  }
}

async function probeStrk20(
  account: WalletAccountV6,
): Promise<Pick<WalletState, "strk20" | "registered" | "strk20Note">> {
  try {
    await account.strk20Balances([STRK]);
    return { strk20: true, registered: true, strk20Note: null };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (isNotRegistered(message)) return { strk20: true, registered: false, strk20Note: null };
    const unsupported = /not.?implemented|method not found|unknown method|unsupported|-32601/i.test(message);
    return unsupported
      ? { strk20: false, registered: null, strk20Note: "This wallet doesn't support STRK20 yet. Your trades will be public." }
      : { strk20: true, registered: null, strk20Note: message };
  }
}

export function isNotRegistered(message: string): boolean {
  return /NOT_REGISTERED/i.test(message);
}

export function lastWalletName(): string | null {
  try {
    return localStorage.getItem(LAST_WALLET);
  } catch {
    return null;
  }
}

export function onWrongNetwork(chainId: string | null): boolean {
  return chainId !== null && BigInt(chainId) !== BigInt(CHAIN_ID);
}
