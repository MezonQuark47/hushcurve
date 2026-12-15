"use client";
import { useEffect, useState } from "react";
import type { WalletWithStarknetFeatures } from "@starknet-io/get-starknet-wallet-standard/features";
import { isReady, READY_STORE_URL } from "@/components/Setup";
import { discovery, rescanWallets } from "@/state/discovery";
import { useWallet, type StarknetWallet } from "@/state/wallet";

// MetaMask's Starknet snap pops an unlock prompt on every probe, so it stays out.
const hidden = (name: string) => /metamask/i.test(name);

export function WalletPicker() {
  const { pickerOpen, closePicker, connect, connecting, connectingTo, cancelConnect, error } = useWallet();
  const [wallets, setWallets] = useState<WalletWithStarknetFeatures[]>([]);

  useEffect(() => {
    const store = discovery();
    setWallets(store.getWallets().slice());
    return store.subscribe((next) => setWallets(next.slice()));
  }, []);

  useEffect(() => {
    if (!pickerOpen) return;
    rescanWallets();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closePicker();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pickerOpen, closePicker]);

  if (!pickerOpen) return null;
  const list = wallets
    .filter((w) => !hidden(w.name))
    .sort((a, b) => Number(isReady(b.name)) - Number(isReady(a.name)));

  return (
    <div className="overlay" onClick={closePicker}>
      <div className="picker" role="dialog" aria-modal="true" aria-label="Connect a wallet" onClick={(e) => e.stopPropagation()}>
        <h3>Connect a wallet</h3>
        <p>
          Private orders run through Ready, which has the STRK20 pool built in. Any other Starknet wallet can still trade
          in the open.
        </p>
        <div className="picker-list">
          {list.map((w) => (
            <button key={w.name} onClick={() => connect(w as unknown as StarknetWallet)} disabled={connecting}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={w.icon} alt="" />
              {w.name}
              {isReady(w.name) && <small className="pick">Recommended</small>}
            </button>
          ))}
          {!list.some((w) => isReady(w.name)) && (
            <a className="picker-get" href={READY_STORE_URL} target="_blank" rel="noreferrer">
              <span>Ready is not installed in this browser</span>
              <b>Get Ready X →</b>
            </a>
          )}
        </div>
        {connecting && connectingTo && (
          <div className="picker-wait" role="status">
            <p>
              Approve Hushcurve in the {connectingTo} window. If none opened, click {connectingTo} in the browser toolbar:
              the request waits there, and the wallet may need unlocking first.
            </p>
            <button className="btn small ghost" onClick={cancelConnect}>
              Cancel
            </button>
          </div>
        )}
        {error && <p className="warn" style={{ marginTop: 14 }}>{error}</p>}
      </div>
    </div>
  );
}
