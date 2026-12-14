"use client";
import { useEffect, useState } from "react";
import { createStore } from "@starknet-io/get-starknet-discovery";
import type { WalletWithStarknetFeatures } from "@starknet-io/get-starknet-wallet-standard/features";
import { useWallet, type StarknetWallet } from "@/state/wallet";

// MetaMask's Starknet snap pops an unlock prompt on every probe, so it stays out.
const hidden = (name: string) => /metamask/i.test(name);

export function WalletPicker() {
  const { pickerOpen, closePicker, connect, connecting, error } = useWallet();
  const [wallets, setWallets] = useState<WalletWithStarknetFeatures[]>([]);

  useEffect(() => {
    const store = createStore({ eip1193Adapters: [] });
    setWallets(store.getWallets().slice());
    return store.subscribe((next) => setWallets(next.slice()));
  }, []);

  useEffect(() => {
    if (!pickerOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closePicker();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pickerOpen, closePicker]);

  if (!pickerOpen) return null;
  const list = wallets.filter((w) => !hidden(w.name));

  return (
    <div className="overlay" onClick={() => !connecting && closePicker()}>
      <div className="picker" role="dialog" aria-modal="true" aria-label="Connect a wallet" onClick={(e) => e.stopPropagation()}>
        <h3>Connect a wallet</h3>
        <p>
          Private orders need a wallet that speaks STRK20. Ready does today. Any Starknet wallet can still trade in the
          open.
        </p>
        {list.length ? (
          <div className="picker-list">
            {list.map((w) => (
              <button key={w.name} onClick={() => connect(w as unknown as StarknetWallet)} disabled={connecting}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={w.icon} alt="" />
                {w.name}
                <small>{/ready|argent/i.test(w.name) ? "STRK20" : "public only?"}</small>
              </button>
            ))}
          </div>
        ) : (
          <p className="muted">
            No Starknet wallet found in this browser. Install{" "}
            <a className="link" href="https://www.ready.co/" target="_blank" rel="noreferrer">
              Ready
            </a>{" "}
            and switch it to Sepolia.
          </p>
        )}
        {error && <p className="warn" style={{ marginTop: 14 }}>{error}</p>}
      </div>
    </div>
  );
}
