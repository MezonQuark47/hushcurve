"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Board } from "@/components/Board";
import { Spotlight } from "@/components/Spotlight";
import { useFeedContext } from "@/components/FeedProvider";
import { Party, Redacted } from "@/components/Redacted";
import { spotPrice } from "@/lib/curve";
import { QUOTE_SYMBOL } from "@/lib/config";
import { compact, date, percent, price, quote } from "@/lib/format";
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
          <div className="kicker rise">Private trading on Starknet</div>
          <h1 className="rise d1">
            Public charts.
            <br />
            <Redacted chars={4.2} label="Private" /> <em>wallets.</em>
          </h1>
          <p className="lede rise d2">
            Launch a token on a bonding curve and trade it like on any launchpad. Price, volume and market cap are public.
            Trades routed through the <span className="hl">STRK20 privacy pool</span> don&apos;t reveal the wallet:
            no copy-trading, no dev-wallet tracking, no wallet history to dig through.
          </p>
          <div className="actions rise d3">
            <Link href="/launch" className="btn">
              Launch a token
            </Link>
            <Link href="/method" className="link">
              How it works
            </Link>
          </div>
          <p className="ready-note rise d3">
            Private trades run through <b>Ready</b> on Starknet Sepolia.{" "}
            <Link href="/vault">Set up private trading</Link>
          </p>
        </div>
        <Exhibit trade={feed?.trades[0] ?? null} />
      </section>

      <section className="figures">
        <Figure label="Tokens launched" value={String(tokens.length)} />
        <Figure label="Trades" value={String(trades)} />
        <Figure label="Private trades" value={trades ? percent(viaPool / trades, 0) : "—"} />
        <Figure label="Volume" value={quote(volume, 0)} unit={QUOTE_SYMBOL} />
      </section>

      <Spotlight tokens={tokens} />

      {error && !feed ? (
        <div className="empty">
          <h3>Can&apos;t reach Starknet right now.</h3>
          <p>{error}</p>
        </div>
      ) : (
        <Board tokens={tokens} now={now} loading={!feed} />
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
    <aside className="exhibit rise d2" aria-label="The latest trade, as it appears on-chain">
      <div className="exhibit-head">
        <h3>Latest trade</h3>
        <span className="kicker">{specimen ? "Example" : "On-chain"}</span>
      </div>
      <dl>
        <dt>Token</dt>
        <dd>{trade ? `$${trade.symbol}` : "$QUIET"}</dd>
        <dt>Side</dt>
        <dd className={!trade || trade.isBuy ? "buy" : "sell"}>{!trade || trade.isBuy ? "Buy" : "Sell"}</dd>
        <dt>Amount</dt>
        <dd>{trade ? compact(BigInt(trade.tokens)) : "41.2M"} tokens</dd>
        <dt>Value</dt>
        <dd>{trade ? quote(BigInt(trade.quote)) : "2.40"} {QUOTE_SYMBOL}</dd>
        <dt>Price after</dt>
        <dd>{trade ? price(p) : "0.0{7}318"} {QUOTE_SYMBOL}</dd>
        <dt>When</dt>
        <dd>{trade ? date(trade.timestamp) : "12 Dec, 14:02"}</dd>
        <dt>Wallet</dt>
        <dd>{withheld ? <Redacted chars={13} thin /> : <Party address={trade.trader} />}</dd>
      </dl>
      <p className="note">
        Every line above is public on Starknet
        {withheld ? ", except the wallet. The trade went through the privacy pool, so there is no address to show." : ". This was a public trade, so the wallet is visible."}
      </p>
      <span className="stamp">{withheld ? "Wallet hidden" : "Public trade"}</span>
    </aside>
  );
}
