"use client";
import Link from "next/link";
import { liveMarketCap, progress, quoteToComplete } from "@/lib/curve";
import { QUOTE_SYMBOL } from "@/lib/config";
import { compact, percent, quote } from "@/lib/format";
import type { TokenRow } from "@/lib/types";
import { Redacted } from "./Redacted";
import { Sigil } from "./Sigil";

/**
 * The curve closest to selling out, pinned above the board: the one a trader most wants
 * to see, and the one whose graduation everyone else is waiting on.
 */
export function Spotlight({ tokens }: { tokens: TokenRow[] }) {
  const lead = tokens
    .filter((t) => t.phase === "trading" && BigInt(t.tokensLeft) < 8n * 10n ** 26n)
    .sort((a, b) => Number(BigInt(a.tokensLeft) - BigInt(b.tokensLeft)))[0];
  if (!lead) return null;

  const p = progress(BigInt(lead.tokensLeft));
  const toGo = quoteToComplete(
    {
      virtualQuote: BigInt(lead.virtualQuote),
      virtualTokens: BigInt(lead.virtualTokens),
      realQuote: BigInt(lead.realQuote),
      tokensLeft: BigInt(lead.tokensLeft),
    },
    100n,
  );

  return (
    <section className="spotlight" aria-label="Closest to graduation">
      <span className="stamp spotlight-stamp">Next to graduate</span>
      <Link href={`/t/${lead.address}`} className="spotlight-face">
        <Sigil address={lead.address} symbol={lead.symbol} image={lead.image} size={112} />
        <div>
          <span className="kicker">Closest to graduation</span>
          <h3>{lead.name}</h3>
          <span className="ticker">${lead.symbol}</span>
          <p className="spotlight-creator">
            Creator {lead.privateLaunch ? <Redacted chars={9} thin /> : <span className="mono">on the record</span>}
          </p>
        </div>
      </Link>
      <div className="spotlight-stats">
        <div>
          <span className="kicker">Market cap</span>
          <strong>
            {compact(liveMarketCap(lead))} <small>{QUOTE_SYMBOL}</small>
          </strong>
        </div>
        <div>
          <span className="kicker">To graduate</span>
          <strong>
            {quote(toGo, 1)} <small>{QUOTE_SYMBOL}</small>
          </strong>
        </div>
        <div className="spotlight-meter">
          <div className="meter thick">
            <i style={{ width: `${p * 100}%` }} />
          </div>
          <div className="meter-label">
            <span>{percent(p, 1)} of the curve sold</span>
            <span>then a locked Ekubo pool</span>
          </div>
        </div>
        <Link href={`/t/${lead.address}`} className="btn">
          Trade ${lead.symbol}
        </Link>
      </div>
    </section>
  );
}
