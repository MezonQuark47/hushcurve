"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { hiddenShare } from "@/components/Board";
import { useFeedContext } from "@/components/FeedProvider";
import { Sigil } from "@/components/Sigil";
import { CURVE_SUPPLY } from "@/lib/config";
import { percent, strk } from "@/lib/format";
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
  const graduated = tokens.filter((t) => t.phase === "graduated").length;
  const circulating = tokens.reduce((n, t) => n + (CURVE_SUPPLY - BigInt(t.tokensLeft)), 0n);
  const held = tokens.reduce((n, t) => n + BigInt(t.poolHeld ?? "0"), 0n);
  const unseen = circulating > 0n ? Number((held * 10_000n) / circulating) / 10_000 : null;

  const ranked = [...tokens].sort((a, b) => Number(BigInt(b.volume) - BigInt(a.volume)));

  return (
    <div className="article stats" style={{ maxWidth: "none" }}>
      <span className="kicker">Live from the Sepolia launchpad</span>
      <h1>The numbers</h1>
      <p className="lede" style={{ maxWidth: "34em" }}>
        Read straight from the launchpad's events and the STRK20 pool's balances. Nothing here is self-reported.
      </p>

      <section className="figures stats-figures">
        <Figure label="Tokens launched" value={String(tokens.length)} note={`${privateLaunches} with the creator withheld`} />
        <Figure
          label="Trades"
          value={String(trades)}
          note={trades ? `${percent(viaPool / trades, 0)} came through the pool` : "none yet"}
        />
        <Figure label="Volume" value={strk(volume, 1)} unit="STRK" note="buys and sells on the curves" />
        <Figure
          label="Held unseen"
          value={unseen === null ? "—" : percent(unseen, 1)}
          note="of all circulating supply sits inside the pool"
        />
        <Figure label="Graduated" value={String(graduated)} note="curves now locked in Ekubo pools" />
        <Figure
          label="Protocol fees"
          value={config ? strk(config.fees, 2) : "—"}
          unit="STRK"
          note="accrued and not yet withdrawn"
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
              <th className="num">Via pool</th>
              <th className="num">Volume</th>
              <th className="num">Held unseen</th>
              <th className="num">Stage</th>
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
                    {t.privateLaunch ? "withheld" : "on record"}
                  </td>
                  <td className="num">{t.trades}</td>
                  <td className="num">{t.trades ? percent(t.privateTrades / t.trades, 0) : "—"}</td>
                  <td className="num">{strk(BigInt(t.volume), 1)}</td>
                  <td className="num">{share === null ? "—" : percent(share, 0)}</td>
                  <td className="num">{t.phase}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      <h2>What the figures mean</h2>
      <p>
        <b>Via pool</b> counts trades whose sender was a STRK20 relayer rather than a wallet. <b>Held unseen</b> is the
        token balance of the pool contract divided by everything sold off the curves: the share of supply nobody can
        attribute to an address. Both come from public data; neither needs anyone&apos;s viewing key.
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
