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
  strk20Note: string | null;
  pickerOpen: boolean;
  connecting: boolean;
  error: string | null;
  openPicker: () => void;
  closePicker: () => void;
  connect: (wallet: StarknetWallet) => Promise<void>;
  disconnect: () => void;
};

const LAST_WALLET = "hushcurve.wallet";

export const useWallet = create<WalletState>((set) => ({
  wallet: null,
  account: null,
  address: null,
  chainId: null,
  strk20: null,
  strk20Note: null,
  pickerOpen: false,
  connecting: false,
  error: null,

  openPicker: () => set({ pickerOpen: true, error: null }),
  closePicker: () => set({ pickerOpen: false }),

  connect: async (wallet) => {
    set({ connecting: true, error: null });
    try {
      const account = await WalletAccountV6.connect(provider(), wallet);
      const accounts = await walletV6.requestAccounts(wallet);
      if (!Array.isArray(accounts) || accounts.length === 0) throw new Error("The wallet returned no account.");
      const address = validateAndParseAddress(accounts[0]);
      const chainId = String(await walletV6.requestChainId(wallet));
      set({ wallet, account, address, chainId, pickerOpen: false });
      try {
        localStorage.setItem(LAST_WALLET, wallet.name);
      } catch {}
      void probeStrk20(account).then((r) => set(r));
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    } finally {
      set({ connecting: false });
    }
  },

  disconnect: () => {
    try {
      localStorage.removeItem(LAST_WALLET);
    } catch {}
    set({ wallet: null, account: null, address: null, chainId: null, strk20: null, strk20Note: null });
  },
}));

async function probeStrk20(account: WalletAccountV6): Promise<Pick<WalletState, "strk20" | "strk20Note">> {
  try {
    await account.strk20Balances([STRK]);
    return { strk20: true, strk20Note: null };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const unsupported = /not.?implemented|method not found|unknown method|unsupported|-32601/i.test(message);
    return unsupported
      ? { strk20: false, strk20Note: "This wallet does not speak STRK20 yet. Trades go out in the open." }
      : { strk20: true, strk20Note: message };
  }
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
