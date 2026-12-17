"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { hiddenShare } from "@/lib/curve";
import { useFeedContext } from "@/components/FeedProvider";
import { Sigil } from "@/components/Sigil";
import { CURVE_SUPPLY, QUOTE_SYMBOL } from "@/lib/config";
import { percent, quote, supplyShare } from "@/lib/format";
import { readConfig, type OnChainConfig } from "@/lib/rpc";

export default function StatsPage() {
  const { feed } = useFeedContext();
  const [config, setConfig] = useState<OnChainConfig | null>(null);
  useEffect(() => {
    readConfig().then(setConfig).catch(() => {});
  }, []);

  const tokens = feed?.tokens ?? [];
  const privateLaunches = tokens.filter((t) => t.privateLaunch).length;
  const trades = tokens.reduce((n, t) => n + t.trades, 0);
  const viaPool = tokens.reduce((n, t) => n + t.privateTrades, 0);
  const volume = tokens.reduce((n, t) => n + BigInt(t.volume), 0n);
  const toCreators = tokens.reduce((n, t) => n + BigInt(t.creatorEarned), 0n);
  const graduated = tokens.filter((t) => t.phase === "graduated").length;
  const circulating = tokens.reduce((n, t) => n + (CURVE_SUPPLY - BigInt(t.tokensLeft)), 0n);
  const held = tokens.reduce((n, t) => n + BigInt(t.poolHeld ?? "0"), 0n);
  const unseen = circulating > 0n ? Number((held * 10_000n) / circulating) / 10_000 : null;

  const ranked = [...tokens].sort((a, b) => Number(BigInt(b.volume) - BigInt(a.volume)));

  return (
    <div className="article stats" style={{ maxWidth: "none" }}>
      <span className="kicker">Live from Starknet Sepolia</span>
      <h1>Stats</h1>
      <p className="lede" style={{ maxWidth: "34em" }}>
        Read directly from launchpad events, Ekubo swaps and STRK20 pool balances. Nothing here is self-reported.
      </p>

      <section className="figures stats-figures">
        <Figure label="Tokens launched" value={String(tokens.length)} note={`${privateLaunches} launched privately`} />
        <Figure
          label="Trades"
          value={String(trades)}
          note={trades ? `${percent(viaPool / trades, 0)} private` : "none yet"}
        />
        <Figure label="Volume" value={quote(volume, 1)} unit={QUOTE_SYMBOL} note="on bonding curves and graduated Ekubo pools" />
        <Figure
          label="Held privately"
          value={unseen === null ? "—" : percent(unseen, 1)}
          note="of circulating supply is shielded"
        />
        <Figure label="Graduated" value={String(graduated)} note="tokens with liquidity locked in Ekubo" />
        <Figure
          label="Earned by creators"
          value={quote(toCreators, 2)}
          unit={QUOTE_SYMBOL}
          note={`0.7% of every trade. Hushcurve's 0.3%: ${config ? quote(config.fees, 2) : "—"} ${QUOTE_SYMBOL} not yet withdrawn`}
        />
      </section>

      <h2>By token</h2>
      {ranked.length === 0 ? (
        <p className="muted">Nothing launched yet.</p>
      ) : (
        <table className="ledger">
          <thead>
            <tr>
              <th>Token</th>
              <th>Creator</th>
              <th className="num">Trades</th>
              <th className="num">Private</th>
              <th className="num">Volume</th>
              <th className="num">Held privately</th>
              <th className="num">Status</th>
            </tr>
          </thead>
          <tbody>
            {ranked.map((t) => {
              const share = hiddenShare(t);
              return (
                <tr key={t.address}>
                  <td>
                    <Link href={`/t/${t.address}`} className="token-cell">
                      <Sigil address={t.address} symbol={t.symbol} image={t.image} size={32} />
                      <span>
                        <span className="name" style={{ fontSize: 18 }}>
                          {t.name}
                        </span>{" "}
                        <span className="ticker">${t.symbol}</span>
                      </span>
                    </Link>
                  </td>
                  <td className="mono" style={{ fontSize: 12 }}>
                    {t.privateLaunch ? "private" : "public"}
                  </td>
                  <td className="num">{t.trades}</td>
                  <td className="num">{t.trades ? percent(t.privateTrades / t.trades, 0) : "—"}</td>
                  <td className="num">{quote(BigInt(t.volume), 1)}</td>
                  <td className="num">{share === null ? "—" : supplyShare(share)}</td>
                  <td className="num">{t.phase}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      <h2>What the figures mean</h2>
      <p>
        <b>Private</b> counts trades submitted by a STRK20 relayer instead of a wallet. <b>Held privately</b> is the
        privacy pool&apos;s balance of a token divided by everything sold on its curve: the share of supply nobody can
        tie to an address. Both come from public data; neither needs anyone&apos;s viewing key.
      </p>
    </div>
  );
}

function Figure({ label, value, unit, note }: { label: string; value: string; unit?: string; note: string }) {
  return (
    <div className="figure">
      <span className="kicker">{label}</span>
      <strong>
        {value}
        {unit && <small>{unit}</small>}
      </strong>
      <span className="figure-note">{note}</span>
    </div>
  );
}
