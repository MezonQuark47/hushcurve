"use client";
import { useEffect } from "react";
import { create } from "zustand";

const KEY = "hushcurve.slippage";
const CHOICES = [100n, 200n, 500n, 1000n];

/** How far the fill may fall short of the quote before the order reverts. Kept per browser. */
export const useSlippage = create<{ bps: bigint; setBps: (bps: bigint) => void }>((set) => ({
  bps: 200n,
  setBps: (bps) => {
    set({ bps });
    try {
      localStorage.setItem(KEY, bps.toString());
    } catch {}
  },
}));

export function SlippagePicker({ floor }: { floor?: bigint }) {
  const { bps, setBps } = useSlippage();
  useEffect(() => {
    try {
      const saved = localStorage.getItem(KEY);
      if (saved && CHOICES.includes(BigInt(saved))) useSlippage.setState({ bps: BigInt(saved) });
    } catch {}
  }, []);

  return (
    <div className="slippage" role="group" aria-label="Max slippage">
      <span className="kicker">Max slippage</span>
      <div className="chips">
        {CHOICES.map((c) => (
          <button key={String(c)} aria-pressed={bps === c} onClick={() => setBps(c)}>
            {Number(c) / 100}%
          </button>
        ))}
      </div>
      {floor !== undefined && bps < floor && (
        <span className="slippage-note">{Number(floor) / 100}% while the anti-snipe fee runs</span>
      )}
    </div>
  );
}
