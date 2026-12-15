"use client";
import { shortAddress } from "@/lib/format";
import { useWallet } from "@/state/wallet";

export function WalletButton() {
  const { address, strk20, connecting, openPicker, disconnect } = useWallet();

  if (!address) {
    return (
      <button className="btn small" onClick={openPicker} disabled={connecting}>
        {connecting ? "Connecting…" : "Connect wallet"}
      </button>
    );
  }

  return (
    <button
      className="btn small ghost wallet-btn"
      onClick={disconnect}
      title={strk20 === false ? "Connected. This wallet cannot use the privacy pool." : "Connected. Click to disconnect."}
    >
      <span className={strk20 === false ? "dot off" : "dot"} />
      <span className="mono">{shortAddress(address)}</span>
    </button>
  );
}
