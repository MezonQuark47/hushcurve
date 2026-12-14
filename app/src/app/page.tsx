"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Board } from "@/components/Board";
import { useFeedContext } from "@/components/FeedProvider";
import { Party, Redacted } from "@/components/Redacted";
import { spotPrice } from "@/lib/curve";
import { compact, date, percent, price, strk } from "@/lib/format";
import type { TradeRow } from "@/lib/types";

export default function FloorPage() {
  const { feed, error } = useFeedContext();
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() / 1000), 10_000);
    return () => clearInterval(t);
  }, []);

  const tokens = feed?.tokens ?? [];
  const trades = tokens.reduce((n, t) => n + t.trades, 0);
  const viaPool = tokens.reduce((n, t) => n + t.privateTrades, 0);
  const volume = tokens.reduce((n, t) => n + BigInt(t.volume), 0n);

  return (
    <>
      <section className="front">
        <div>
          <div className="kicker rise">Bonding-curve launches · Starknet</div>
          <h1 className="rise d1">
            The tape is public.
            <br />
            <em>The</em> <Redacted chars={4.2} label="buyers" /> <em>are not.</em>
          </h1>
          <p className="lede rise d2">
            Launch a token on a bonding curve and trade it the way you would anywhere else. Price, size and volume go on
            the public tape. Orders that come through the <span className="hl">STRK20 privacy pool</span> leave no wallet
            behind: no copy-trade alerts, no dev wallet to watch, no history to dig through.
          </p>
          <div className="actions rise d3">
            <Link href="/launch" className="btn">
              File a launch
            </Link>
            <Link href="/method" className="link">
              Read the method
            </Link>
          </div>
          <p className="ready-note rise d3">
            Private orders run through <b>Ready</b> on Starknet Sepolia.{" "}
            <Link href="/vault">Five steps to set it up</Link>
          </p>
        </div>
        <Exhibit trade={feed?.trades[0] ?? null} />
      </section>

      <section className="figures">
        <Figure label="Tokens filed" value={String(tokens.length)} />
        <Figure label="Trades on the tape" value={String(trades)} />
        <Figure label="Came through the pool" value={trades ? percent(viaPool / trades, 0) : "—"} />
        <Figure label="Volume" value={strk(volume, 0)} unit="STRK" />
      </section>

      {error && !feed ? (
        <div className="empty">
          <h3>The chain is not answering.</h3>
          <p>{error}</p>
        </div>
      ) : (
        <Board tokens={tokens} now={now} />
      )}
    </>
  );
}

function Figure({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <div className="figure">
      <span className="kicker">{label}</span>
      <strong>
        {value}
        {unit && <small>{unit}</small>}
      </strong>
    </div>
  );
}

function Exhibit({ trade }: { trade: TradeRow | null }) {
  const specimen = !trade;
  const p = trade ? spotPrice({ virtualQuote: BigInt(trade.virtualQuote), virtualTokens: BigInt(trade.virtualTokens) }) : 0;
  const withheld = specimen || trade.private;

  return (
    <aside className="exhibit rise d2" aria-label="The latest trade, as the chain sees it">
      <div className="exhibit-head">
        <h3>Exhibit A</h3>
        <span className="kicker">{specimen ? "Specimen" : "Latest trade"}</span>
      </div>
      <dl>
        <dt>Token</dt>
        <dd>{trade ? `$${trade.symbol}` : "$QUIET"}</dd>
        <dt>Side</dt>
        <dd className={!trade || trade.isBuy ? "buy" : "sell"}>{!trade || trade.isBuy ? "Buy" : "Sell"}</dd>
        <dt>Size</dt>
        <dd>{trade ? compact(BigInt(trade.tokens)) : "41.2M"} tokens</dd>
        <dt>Settled</dt>
        <dd>{trade ? strk(BigInt(trade.quote)) : "2.40"} STRK</dd>
        <dt>Price after</dt>
        <dd>{trade ? price(p) : "0.0{7}318"} STRK</dd>
        <dt>When</dt>
        <dd>{trade ? date(trade.timestamp) : "12 Dec, 14:02"}</dd>
        <dt>Wallet</dt>
        <dd>{withheld ? <Redacted chars={13} thin /> : <Party address={trade.trader} />}</dd>
      </dl>
      <p className="note">
        Every line above is on Starknet for anyone to read
        {withheld ? ", except the last one. The order came through the pool, so there is no wallet to show." : ". This one was placed in the open."}
      </p>
      <span className="stamp">{withheld ? "Wallet withheld" : "Filed in the open"}</span>
    </aside>
  );
}
