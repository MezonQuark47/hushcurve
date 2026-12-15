"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { use, useEffect, useState } from "react";
import { hiddenShare } from "@/components/Board";
import { CreatorFees } from "@/components/CreatorFees";
import { useFeedContext } from "@/components/FeedProvider";
import { PriceChart } from "@/components/PriceChart";
import { Party } from "@/components/Redacted";
import { Sigil } from "@/components/Sigil";
import { Tape } from "@/components/Tape";
import { TradePanel } from "@/components/TradePanel";
import { useTokenDetail } from "@/hooks/data";
import { EXPLORER } from "@/lib/config";
import { liveMarketCap, livePrice, progress, quoteToComplete } from "@/lib/curve";
import { compact, date, percent, price, shortAddress, strk } from "@/lib/format";

export default function TokenPage({ params }: { params: Promise<{ address: string }> }) {
  const { address } = use(params);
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

  if (!data) {
    return (
      <div className="empty">
        <h3>{error ? "Token not found." : "Loading…"}</h3>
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
            <a href={`${EXPLORER}/contract/${token.address}`} target="_blank" rel="noreferrer">
              {shortAddress(token.address)}
            </a>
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
          <span className="sub">{graduated ? "STRK per token, on Ekubo" : "STRK per token"}</span>
        </div>
        <div>
          <span className="kicker">Market cap</span>
          <strong>{compact(liveMarketCap(token))}</strong>
          <span className="sub">STRK</span>
        </div>
        <div>
          <span className="kicker">Bonding curve</span>
          <strong>{percent(p)}</strong>
          <span className="sub">{token.phase === "trading" ? `${strk(toGo)} STRK to graduate` : "complete"}</span>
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

      <section className="dossier">
        <div>
          <div className="panel-title">
            <h2>Price</h2>
            <span className="kicker">STRK per token, after each trade</span>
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
