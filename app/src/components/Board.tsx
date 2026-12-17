"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { hiddenShare, liveMarketCap, progress } from "@/lib/curve";
import { QUOTE_SYMBOL } from "@/lib/config";
import { ago, compact, isFlat, percent, signedPercent, supplyShare } from "@/lib/format";
import type { TokenRow } from "@/lib/types";
import { Sigil } from "./Sigil";
import { TokenCard } from "./TokenCard";

type Filter = "trending" | "new" | "close" | "graduated" | "private";
type View = "cards" | "list";

const FILTERS: { key: Filter; label: string }[] = [
  { key: "trending", label: "Trending" },
  { key: "new", label: "Newest" },
  { key: "close", label: "About to graduate" },
  { key: "graduated", label: "Graduated" },
  { key: "private", label: "Private launches" },
];

const VIEW_KEY = "hushcurve.view";
const ADDRESS = /^0x[0-9a-f]{50,64}$/i;

function arrange(tokens: TokenRow[], filter: Filter): TokenRow[] {
  const list = [...tokens];
  switch (filter) {
    case "trending":
      return list.sort((a, b) => Number(BigInt(b.volume24h) - BigInt(a.volume24h)) || b.trades - a.trades);
    case "close":
      return list
        .filter((t) => t.phase === "trading")
        .sort((a, b) => Number(BigInt(a.tokensLeft) - BigInt(b.tokensLeft)));
    case "graduated":
      return list.filter((t) => t.phase !== "trading");
    case "private":
      return list.filter((t) => t.privateLaunch);
    default:
      return list;
  }
}

export function Board({ tokens, now, loading = false }: { tokens: TokenRow[]; now: number; loading?: boolean }) {
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>("trending");
  const [view, setView] = useState<View>("cards");
  const [query, setQuery] = useState("");

  useEffect(() => {
    try {
      const saved = localStorage.getItem(VIEW_KEY);
      if (saved === "cards" || saved === "list") setView(saved);
    } catch {}
  }, []);
  function choose(v: View) {
    setView(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {}
  }

  const serials = useMemo(() => new Map(tokens.map((t, i) => [t.address, tokens.length - i])), [tokens]);
  const q = query.trim().toLowerCase();
  const rows = useMemo(() => {
    const arranged = arrange(tokens, filter);
    if (!q) return arranged;
    // Only a well-formed hex prefix is compared as an address; anything else would throw.
    const hex = /^0x[0-9a-f]+$/.test(q) ? BigInt(q).toString(16) : null;
    return arranged.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.symbol.toLowerCase().includes(q.replace(/^\$/, "")) ||
        (hex !== null && BigInt(t.address).toString(16).startsWith(hex)),
    );
  }, [tokens, filter, q]);

  function onSearchKey(e: React.KeyboardEvent<HTMLInputElement>) {
    // Pasting a full contract address and pressing Enter opens that token.
    if (e.key === "Enter" && ADDRESS.test(query.trim())) router.push(`/t/${query.trim()}`);
  }

  return (
    <section>
      <div className="section-head board-head">
        <h2>Tokens</h2>
        <div className="board-tools">
          <label className="search">
            <span className="kicker">Search</span>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onSearchKey}
              placeholder="Name, $ticker or address"
              spellCheck={false}
            />
          </label>
          <div className="tabs" role="group" aria-label="View">
            <button aria-pressed={view === "cards"} onClick={() => choose("cards")}>
              Cards
            </button>
            <button aria-pressed={view === "list"} onClick={() => choose("list")}>
              List
            </button>
          </div>
        </div>
      </div>
      <div className="tabs filter-tabs" role="group" aria-label="Filter tokens">
        {FILTERS.map((f) => (
          <button key={f.key} aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>
            {f.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="card-grid">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="card skeleton" aria-hidden="true" />
          ))}
        </div>
      ) : tokens.length === 0 ? (
        <div className="empty">
          <h3>No tokens yet.</h3>
          <p>Be the first to launch one.</p>
          <Link href="/launch" className="btn">
            Launch a token
          </Link>
        </div>
      ) : rows.length === 0 ? (
        <div className="empty">
          <h3>Nothing matches.</h3>
          <p>{q ? "Try another name, ticker or address." : "No token fits this filter yet."}</p>
        </div>
      ) : view === "cards" ? (
        <div className="card-grid">
          {rows.map((t) => (
            <TokenCard key={t.address} token={t} serial={serials.get(t.address) ?? 0} now={now} />
          ))}
        </div>
      ) : (
        <table className="ledger">
          <thead>
            <tr>
              <th>#</th>
              <th>Token</th>
              <th className="num">Market cap</th>
              <th className="num">24h</th>
              <th>Bonding curve</th>
              <th className="num" title="Share of circulating supply shielded in the STRK20 pool">
                Held privately
              </th>
              <th className="num">Trades · private</th>
              <th className="num">Last trade</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => {
              const p = progress(BigInt(t.tokensLeft));
              const share = hiddenShare(t);
              return (
                <tr key={t.address} className="row-link" onClick={() => router.push(`/t/${t.address}`)}>
                  <td className="serial">{String(serials.get(t.address) ?? 0).padStart(3, "0")}</td>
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
                    {compact(liveMarketCap(t))} <span className="muted">{QUOTE_SYMBOL}</span>
                  </td>
                  <td className={`num ${isFlat(t.change24h, 0) ? "muted" : t.change24h >= 0 ? "buy" : "sell"}`}>
                    {signedPercent(t.change24h, 0)}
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
                  <td className="num">{share === null ? "—" : supplyShare(share)}</td>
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
