import { EXPLORER, QUOTE_SYMBOL } from "@/lib/config";
import { ago, compact, price, quote } from "@/lib/format";
import type { TradeRow } from "@/lib/types";
import { Party } from "./Redacted";

export function Tape({ trades, now }: { trades: TradeRow[]; now: number }) {
  if (trades.length === 0) {
    return <p className="muted">No trades yet.</p>;
  }
  return (
    <table className="ledger">
      <thead>
        <tr>
          <th>When</th>
          <th>Side</th>
          <th className="num">Tokens</th>
          <th className="num">{QUOTE_SYMBOL}</th>
          <th className="num">Price after</th>
          <th>Wallet</th>
          <th className="num">Tx</th>
        </tr>
      </thead>
      <tbody>
        {[...trades].reverse().map((t, i) => (
          <tr key={`${t.tx}-${trades.length - i}`}>
            <td className="mono muted" style={{ fontSize: 12 }}>
              {ago(t.timestamp, now)} ago
            </td>
            <td>
              <span className={`side ${t.isBuy ? "buy" : "sell"}`}>{t.isBuy ? "Buy" : "Sell"}</span>
              {t.venue === "ekubo" && (
                <span className="venue" title="Traded in the token's Ekubo pool, after graduation">
                  Ekubo
                </span>
              )}
            </td>
            <td className="num">{compact(BigInt(t.tokens))}</td>
            <td className="num">{quote(BigInt(t.quote))}</td>
            <td className="num">{price(t.price)}</td>
            <td>
              <Party address={t.trader} />
            </td>
            <td className="num">
              <a href={`${EXPLORER}/tx/${t.tx}`} target="_blank" rel="noreferrer" className="muted">
                {t.tx.slice(0, 8)}…
              </a>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
