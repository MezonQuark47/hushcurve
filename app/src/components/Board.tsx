"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { CURVE_SUPPLY } from "@/lib/config";
import { marketCap, progress } from "@/lib/curve";
import { ago, compact, percent } from "@/lib/format";
import type { TokenRow } from "@/lib/types";
import { Sigil } from "./Sigil";

type Sort = "new" | "close" | "busy";

const SORTS: { key: Sort; label: string }[] = [
  { key: "new", label: "Newest" },
  { key: "close", label: "Near graduation" },
  { key: "busy", label: "Most traded" },
];

export function hiddenShare(t: TokenRow): number | null {
  if (t.poolHeld === null) return null;
  const circulating = CURVE_SUPPLY - BigInt(t.tokensLeft);
  if (circulating <= 0n) return 0;
  return Number((BigInt(t.poolHeld) * 10_000n) / circulating) / 10_000;
}

export function Board({ tokens, now }: { tokens: TokenRow[]; now: number }) {
  const [sort, setSort] = useState<Sort>("new");
  const router = useRouter();

  const rows = useMemo(() => {
    const list = [...tokens];
    if (sort === "close") list.sort((a, b) => Number(BigInt(a.tokensLeft) - BigInt(b.tokensLeft)));
    if (sort === "busy") list.sort((a, b) => b.trades - a.trades);
    return list;
  }, [tokens, sort]);

  return (
    <section>
      <div className="section-head">
        <h2>On the floor</h2>
        <div className="tabs" role="group" aria-label="Sort tokens">
          {SORTS.map((s) => (
            <button key={s.key} aria-pressed={sort === s.key} onClick={() => setSort(s.key)}>
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="empty">
          <h3>Nothing has been filed yet.</h3>
          <p>The first token launched here gets serial No. 001.</p>
          <Link href="/launch" className="btn">
            File a launch
          </Link>
        </div>
      ) : (
        <table className="ledger">
          <thead>
            <tr>
              <th>No.</th>
              <th>Token</th>
              <th className="num">Market cap</th>
              <th>Curve</th>
              <th className="num" title="Share of circulating supply held inside the STRK20 pool">
                Held unseen
              </th>
              <th className="num">Trades · via pool</th>
              <th className="num">Last trade</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => {
              const serial = tokens.length - tokens.indexOf(t);
              const p = progress(BigInt(t.tokensLeft));
              const share = hiddenShare(t);
              return (
                <tr key={t.address} className="row-link" onClick={() => router.push(`/t/${t.address}`)}>
                  <td className="serial">{String(serial).padStart(3, "0")}</td>
                  <td>
                    <Link href={`/t/${t.address}`} className="token-cell" onClick={(e) => e.stopPropagation()}>
                      <Sigil address={t.address} symbol={t.symbol} image={t.image} size={42} />
                      <span>
                        <span className="name">{t.name}</span>
                        <br />
                        <span className="ticker">${t.symbol}</span>
                      </span>
                    </Link>
                  </td>
                  <td className="num">
                    {compact(marketCap({ virtualQuote: BigInt(t.virtualQuote), virtualTokens: BigInt(t.virtualTokens) }))}{" "}
                    <span className="muted">STRK</span>
                  </td>
                  <td style={{ width: 190 }}>
                    <div className={t.phase === "trading" ? "meter" : "meter done"}>
                      <i style={{ width: `${p * 100}%` }} />
                    </div>
                    <div className="meter-label">
                      <span>{percent(p, 0)}</span>
                      <span>{t.phase === "trading" ? "trading" : t.phase}</span>
                    </div>
                  </td>
                  <td className="num">{share === null ? "—" : percent(share, 0)}</td>
                  <td className="num">
                    {t.trades} · {t.trades ? percent(t.privateTrades / t.trades, 0) : "—"}
                  </td>
                  <td className="num muted">{t.lastTradeAt ? ago(t.lastTradeAt, now) : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
