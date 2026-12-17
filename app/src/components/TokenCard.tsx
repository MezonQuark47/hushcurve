"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { hiddenShare, liveMarketCap, progress, quoteToComplete } from "@/lib/curve";
import { QUOTE_SYMBOL } from "@/lib/config";
import { ago, compact, isFlat, percent, quote, shortAddress, supplyShare } from "@/lib/format";
import type { TokenRow } from "@/lib/types";
import { CopyButton } from "./CopyButton";
import { Sigil } from "./Sigil";

/**
 * One token on the board, as a file card: face, name and ticker, market cap with its
 * 24-hour move, the curve meter, and what share of it nobody can attribute. The card
 * shivers when a new trade lands, so a busy board reads as busy at a glance.
 */
export function TokenCard({ token: t, serial, now }: { token: TokenRow; serial: number; now: number }) {
  const [hit, setHit] = useState(false);
  const last = useRef(t.lastTradeAt);
  useEffect(() => {
    if (t.lastTradeAt === last.current) return;
    last.current = t.lastTradeAt;
    setHit(true);
    const timer = setTimeout(() => setHit(false), 1600);
    return () => clearTimeout(timer);
  }, [t.lastTradeAt]);

  const p = progress(BigInt(t.tokensLeft));
  const share = hiddenShare(t);
  const up = t.change24h >= 0;
  // No trade in a day, or none that moved the price: neither green nor red.
  const flat = isFlat(t.change24h);
  const toGo =
    t.phase === "trading"
      ? quoteToComplete(
          {
            virtualQuote: BigInt(t.virtualQuote),
            virtualTokens: BigInt(t.virtualTokens),
            realQuote: BigInt(t.realQuote),
            tokensLeft: BigInt(t.tokensLeft),
          },
          100n,
        )
      : 0n;

  return (
    <div className={`card ${hit ? "hit" : ""}`}>
      <Link href={`/t/${t.address}`} className="card-link">
      <div className="card-head">
        <Sigil address={t.address} symbol={t.symbol} image={t.image} size={58} />
        <div className="card-title">
          <span className="name">{t.name}</span>
          <span className="ticker">${t.symbol}</span>
        </div>
        <span className="card-serial">No. {String(serial).padStart(3, "0")}</span>
      </div>

      <div className="card-cap">
        <div>
          <span className="kicker">Market cap</span>
          <strong>
            {compact(liveMarketCap(t))} <small>{QUOTE_SYMBOL}</small>
          </strong>
        </div>
        <span
          className={`change ${flat ? "muted" : up ? "buy" : "sell"}`}
          title="Price now against 24 hours ago, or against launch for younger tokens"
        >
          {flat ? "" : up ? "▲ " : "▼ "}
          {percent(Math.abs(t.change24h), Math.abs(t.change24h) >= 10 ? 0 : 1)}
        </span>
      </div>

      <div className={t.phase === "trading" ? "meter" : "meter done"}>
        <i style={{ width: `${p * 100}%` }} />
      </div>
      <div className="meter-label">
        <span>{percent(p, 0)} of the curve</span>
        <span>{t.phase === "trading" ? `${quote(toGo, 1)} ${QUOTE_SYMBOL} to graduate` : t.phase === "graduated" ? "trading on Ekubo" : "ready to graduate"}</span>
      </div>

      <div className="card-tags">
        {t.privateLaunch && <span className="tag withheld">Creator withheld</span>}
        {t.phase === "graduated" && <span className="tag graduated">Graduated</span>}
        {share !== null && share > 0 && <span className="tag">{supplyShare(share)} held privately</span>}
      </div>

      <div className="card-foot">
        <span>
          {t.trades} {t.trades === 1 ? "trade" : "trades"} · {t.trades ? percent(t.privateTrades / t.trades, 0) : "0%"} private
        </span>
        <span>{t.lastTradeAt ? `${ago(t.lastTradeAt, now)} ago` : `new · ${ago(t.launchedAt, now)}`}</span>
      </div>
      </Link>
      <div className="card-ca">
        <span className="mono">{shortAddress(t.address)}</span>
        <CopyButton value={t.address} label="Copy CA" />
      </div>
    </div>
  );
}
