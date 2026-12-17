"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { hiddenShare } from "@/lib/curve";
import { CopyButton } from "@/components/CopyButton";
import { CreatorFees } from "@/components/CreatorFees";
import { useFeedContext } from "@/components/FeedProvider";
import { PriceChart } from "@/components/PriceChart";
import { Party } from "@/components/Redacted";
import { Sigil } from "@/components/Sigil";
import { Tape } from "@/components/Tape";
import { TradePanel } from "@/components/TradePanel";
import { useTokenDetail } from "@/hooks/data";
import { EXPLORER, QUOTE_SYMBOL } from "@/lib/config";
import { liveMarketCap, livePrice, progress, quoteToComplete } from "@/lib/curve";
import { compact, date, isFlat, percent, price, quote, shortAddress } from "@/lib/format";

const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? "https://hushcurve.xyz";

export function TokenView({ address }: { address: string }) {
  const { data, error, refresh } = useTokenDetail(address);
  // Set by the launch form: the token exists on-chain, the index has just not caught up yet.
  const justLaunched = useSearchParams().get("new") === "1";
  const [openedAt] = useState(() => Date.now());
  const { refresh: refreshFeed } = useFeedContext();
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() / 1000), 10_000);
    return () => clearInterval(t);
  }, []);

  const stillIndexing = justLaunched && Date.now() - openedAt < 120_000;
  if (!data && stillIndexing) {
    return (
      <div className="empty">
        <h3>Creating your token…</h3>
        <p>The launch went through. The page fills in as soon as the token shows up on-chain, usually within a few seconds.</p>
      </div>
    );
  }

  if (!data && !error) {
    return (
      <div className="skeleton-page" aria-busy="true" aria-label="Loading the token">
        <div className="skeleton sk-head" />
        <div className="skeleton sk-strip" />
        <div className="dossier">
          <div className="skeleton sk-chart" />
          <div className="skeleton sk-slip" />
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="empty">
        <h3>Token not found.</h3>
        {error && <p>{error}</p>}
        <Link className="link" href="/">
          Back to tokens
        </Link>
      </div>
    );
  }

  const { token, trades } = data;
  const curve = { virtualQuote: BigInt(token.virtualQuote), virtualTokens: BigInt(token.virtualTokens) };
  const graduated = token.phase === "graduated";
  const p = progress(BigInt(token.tokensLeft));
  const share = hiddenShare(token);
  const toGo = quoteToComplete(
    {
      virtualQuote: curve.virtualQuote,
      virtualTokens: curve.virtualTokens,
      realQuote: BigInt(token.realQuote),
      tokensLeft: BigInt(token.tokensLeft),
    },
    100n,
  );

  return (
    <>
      <div className="crumbs kicker">
        <Link href="/">Tokens</Link> / ${token.symbol}
      </div>

      <header className="file-head">
        <Sigil address={token.address} symbol={token.symbol} image={token.image} size={96} />
        <div>
          <span className="kicker">${token.symbol}</span>
          <h1>{token.name}</h1>
          <div className="meta">
            <span className="ca">
              <a href={`${EXPLORER}/contract/${token.address}`} target="_blank" rel="noreferrer">
                {shortAddress(token.address)}
              </a>
              <CopyButton value={token.address} label="Copy CA" />
              <CopyButton value={`${SITE}/t/${token.address}`} label="Copy link" />
            </span>
            <span>Launched {date(token.launchedAt)}</span>
            <span>
              Creator <Party address={token.creator} chars={10} />
            </span>
          </div>
        </div>
        <div className="stamps">
          {token.privateLaunch && <span className="stamp">Private launch</span>}
          {token.phase !== "trading" && <span className="stamp done">{token.phase}</span>}
        </div>
      </header>

      <section className="strip">
        <div>
          <span className="kicker">Price</span>
          <strong>{price(livePrice(token))}</strong>
          <span className="sub">
            {graduated ? `${QUOTE_SYMBOL}, on Ekubo` : `${QUOTE_SYMBOL} per token`} ·{" "}
            <span className={isFlat(token.change24h) ? "muted" : token.change24h >= 0 ? "buy" : "sell"}>
              {isFlat(token.change24h) ? "" : token.change24h >= 0 ? "▲ " : "▼ "}
              {percent(Math.abs(token.change24h), 1)} 24h
            </span>
          </span>
        </div>
        <div>
          <span className="kicker">Market cap</span>
          <strong>{compact(liveMarketCap(token))}</strong>
          <span className="sub">{QUOTE_SYMBOL}</span>
        </div>
        <div>
          <span className="kicker">Bonding curve</span>
          <strong>{percent(p)}</strong>
          <span className="sub">{token.phase === "trading" ? `${quote(toGo)} ${QUOTE_SYMBOL} to graduate` : "complete"}</span>
        </div>
        <div>
          <span className="kicker">Held privately</span>
          <strong>{share === null ? "—" : percent(share)}</strong>
          <span className="sub">of circulating supply, shielded</span>
        </div>
        <div>
          <span className="kicker">Trades</span>
          <strong>{token.trades}</strong>
          <span className="sub">{token.trades ? `${percent(token.privateTrades / token.trades, 0)} private` : "none yet"}</span>
        </div>
      </section>

      <section className="curve-band" aria-label="Bonding curve progress">
        <div className={token.phase === "trading" ? "meter thick" : "meter thick done"}>
          <i style={{ width: `${p * 100}%` }} />
        </div>
        <p>
          {token.phase === "trading" ? (
            <>
              <b>{percent(p, 1)} of the curve sold.</b> {compact(BigInt(token.tokensLeft))} tokens are left; {quote(toGo)} {QUOTE_SYMBOL} more
              sells them out, and the curve&apos;s liquidity then moves into a locked Ekubo pool.
            </>
          ) : token.phase === "complete" ? (
            <>
              <b>The curve sold out.</b> Anyone can now graduate it into a locked Ekubo pool from the order slip.
            </>
          ) : (
            <>
              <b>Graduated.</b> The curve sold out and its liquidity sits in a locked Ekubo pool; trading carries on there.
            </>
          )}
        </p>
      </section>

      <section className="dossier">
        <div>
          <div className="panel-title">
            <h2>Price</h2>
            <span className="kicker">{QUOTE_SYMBOL} per token, after each trade</span>
          </div>
          <PriceChart token={token} trades={trades} />
          <div className="panel-title">
            <h2>Trades</h2>
            <span className="kicker">{trades.length} trades</span>
          </div>
          <Tape trades={trades} now={now} />
        </div>
        <div className="side-col">
          <TradePanel
            token={token}
            onSettled={() => {
              void refresh();
              void refreshFeed();
            }}
          />
          <CreatorFees token={token} />
        </div>
      </section>
    </>
  );
}
