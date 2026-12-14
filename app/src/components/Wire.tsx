"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ago, compact, strk } from "@/lib/format";
import { useFeedContext } from "./FeedProvider";
import { Party } from "./Redacted";

export function Wire() {
  const { feed } = useFeedContext();
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() / 1000), 5000);
    return () => clearInterval(t);
  }, []);

  const trades = feed?.trades.slice(0, 24) ?? [];

  return (
    <div className="wire" aria-label="Latest trades">
      <div className="wire-label">The wire</div>
      <div className="wire-window">
        {trades.length === 0 ? (
          <div className="wire-empty">{feed ? "Quiet so far. The first trade will show up here." : "Listening…"}</div>
        ) : (
          // Rendered twice so the crawl loops without a seam.
          <div className="wire-track" style={{ ["--crawl" as string]: `${Math.max(30, trades.length * 7)}s` }}>
            {[0, 1].map((copy) =>
              trades.map((t) => (
                <Link key={`${copy}-${t.tx}-${t.token}`} href={`/t/${t.token}`} className="wire-item" aria-hidden={copy === 1}>
                  <Party address={t.trader} chars={8} plain />
                  <span className={t.isBuy ? "buy" : "sell"}>{t.isBuy ? "bought" : "sold"}</span>
                  <b>
                    {compact(BigInt(t.tokens))} ${t.symbol}
                  </b>
                  <span>for {strk(BigInt(t.quote))} STRK</span>
                  <span className="muted">{ago(t.timestamp, now)}</span>
                </Link>
              )),
            )}
          </div>
        )}
      </div>
    </div>
  );
}
