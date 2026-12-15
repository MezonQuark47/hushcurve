"use client";
import { useEffect, useState } from "react";
import { EXPLORER, LAUNCHPAD, LP_RESERVE, MIGRATOR, QUOTE_SYMBOL } from "@/lib/config";
import { hex } from "@/lib/felt";
import { compact, quote } from "@/lib/format";
import { readGraduation } from "@/lib/rpc";
import type { TokenRow } from "@/lib/types";
import { submit } from "@/state/jobs";
import { useWallet } from "@/state/wallet";

/** What the slip shows once a curve stops trading: a button to graduate it, or where its liquidity went. */
export function Graduation({ token, onSettled }: { token: TokenRow; onSettled: () => void }) {
  const { account, openPicker } = useWallet();
  const [position, setPosition] = useState<{ positionId: number; liquidity: bigint } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (token.phase !== "graduated") return;
    readGraduation(token.address)
      .then(setPosition)
      .catch(() => {});
  }, [token.phase, token.address]);

  if (token.phase === "complete") {
    return (
      <div className="graduation">
        <span className="stamp done small">Curve complete</span>
        <p>
          The bonding curve is complete. {quote(BigInt(token.realQuote))} {QUOTE_SYMBOL} and {compact(LP_RESERVE)} tokens are ready to seed an Ekubo pool.
          Anyone can trigger graduation; the liquidity is locked for good once it lands.
        </p>
        <button
          className="btn wide"
          disabled={busy}
          onClick={async () => {
            if (!account) return openPicker();
            setBusy(true);
            const ok = await submit(`Graduate $${token.symbol}`, {
              kind: "public",
              calls: [{ contractAddress: LAUNCHPAD, entrypoint: "graduate", calldata: [hex(BigInt(token.address))] }],
            });
            setBusy(false);
            if (ok) onSettled();
          }}
        >
          {busy ? "Graduating…" : "Graduate to Ekubo"}
        </button>
      </div>
    );
  }

  return (
    <div className="graduation">
      <span className="stamp done small">Graduated</span>
      <p>
        Its liquidity sits in a full-range Ekubo position that the migrator holds and can never withdraw. The slip
        above trades ${token.symbol} against that pool.
      </p>
      <dl className="receipt">
        <div>
          <dt>Ekubo position</dt>
          <dd>{position ? `#${position.positionId}` : "…"}</dd>
        </div>
        <div>
          <dt>Held by</dt>
          <dd>
            <a href={`${EXPLORER}/contract/${MIGRATOR}`} target="_blank" rel="noreferrer">
              migrator
            </a>
          </dd>
        </div>
      </dl>
    </div>
  );
}
