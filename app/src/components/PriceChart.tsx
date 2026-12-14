"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { VIRTUAL_TOKENS } from "@/lib/config";
import { spotPrice } from "@/lib/curve";
import { compact, date, price, strk } from "@/lib/format";
import type { TokenRow, TradeRow } from "@/lib/types";

type Point = { t: number; p: number; trade: TradeRow | null };

const PAD = { top: 18, right: 64, bottom: 26, left: 0 };

export function PriceChart({ token, trades }: { token: TokenRow; trades: TradeRow[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [hover, setHover] = useState<number | null>(null);
  const height = 300;

  useEffect(() => {
    if (!box.current) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(320, e.contentRect.width)));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);

  const points = useMemo<Point[]>(() => {
    const start = spotPrice({ virtualQuote: BigInt(token.initialVirtualQuote), virtualTokens: VIRTUAL_TOKENS });
    const list: Point[] = [{ t: token.launchedAt, p: start, trade: null }];
    for (const tr of trades) {
      list.push({
        t: tr.timestamp,
        p: spotPrice({ virtualQuote: BigInt(tr.virtualQuote), virtualTokens: BigInt(tr.virtualTokens) }),
        trade: tr,
      });
    }
    return list;
  }, [token, trades]);

  const innerW = width - PAD.left - PAD.right;
  const innerH = height - PAD.top - PAD.bottom;
  const t0 = points[0].t;
  const t1 = Math.max(points[points.length - 1].t, Date.now() / 1000, t0 + 60);
  const prices = points.map((p) => p.p);
  const lo = Math.min(...prices) * 0.96;
  const hi = Math.max(...prices) * 1.04 || 1;
  const x = (t: number) => PAD.left + ((t - t0) / (t1 - t0)) * innerW;
  const y = (p: number) => PAD.top + (1 - (p - lo) / (hi - lo || 1)) * innerH;

  // Price only changes on a trade, so the line steps rather than slopes.
  let d = `M ${x(points[0].t)} ${y(points[0].p)}`;
  for (let i = 1; i < points.length; i++) d += ` H ${x(points[i].t)} V ${y(points[i].p)}`;
  d += ` H ${x(t1)}`;
  const area = `${d} V ${PAD.top + innerH} H ${x(points[0].t)} Z`;

  const ticks = [0, 1, 2, 3].map((i) => lo + ((hi - lo) * i) / 3);

  function onMove(e: React.MouseEvent<SVGRectElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    let best = 0;
    for (let i = 1; i < points.length; i++) {
      if (Math.abs(x(points[i].t) - mx) < Math.abs(x(points[best].t) - mx)) best = i;
    }
    setHover(best);
  }

  const h = hover === null ? null : points[hover];

  return (
    <div className="chart" ref={box}>
      <svg width={width} height={height} role="img" aria-label={`Price of ${token.symbol} over time`}>
        <defs>
          <pattern id="chart-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="6" stroke="var(--rule)" strokeWidth="1.2" />
          </pattern>
        </defs>
        <g className="grid">
          {ticks.map((v) => (
            <line key={v} x1={PAD.left} x2={PAD.left + innerW} y1={y(v)} y2={y(v)} />
          ))}
        </g>
        <g className="axis">
          {ticks.map((v) => (
            <text key={v} x={width - 4} y={y(v)} textAnchor="end" dominantBaseline="middle">
              {price(v)}
            </text>
          ))}
          <text x={PAD.left} y={height - 6}>
            {date(t0)}
          </text>
          <text x={PAD.left + innerW} y={height - 6} textAnchor="end">
            now
          </text>
        </g>
        <path className="area" d={area} />
        <path className="line" d={d} />
        {h && (
          <g>
            <line className="cross" x1={x(h.t)} x2={x(h.t)} y1={PAD.top} y2={PAD.top + innerH} />
            <circle cx={x(h.t)} cy={y(h.p)} r={4.5} fill="var(--paper-hi)" stroke="var(--ink)" strokeWidth={2} />
          </g>
        )}
        <rect
          x={PAD.left}
          y={0}
          width={innerW}
          height={height}
          fill="transparent"
          onMouseMove={onMove}
          onMouseLeave={() => setHover(null)}
        />
      </svg>
      {points.length === 1 && <div className="chart-empty">No trades yet. The curve starts here.</div>}
      {h && (
        <div className="tip" style={{ left: Math.min(x(h.t) + 14, width - 190) }}>
          <div>{date(h.t)}</div>
          <div>{price(h.p)} STRK</div>
          {h.trade ? (
            <div className={h.trade.isBuy ? "buy" : "sell"}>
              {h.trade.isBuy ? "Buy" : "Sell"} {compact(BigInt(h.trade.tokens))} · {strk(BigInt(h.trade.quote))} STRK
            </div>
          ) : (
            <div className="muted">Launch price</div>
          )}
        </div>
      )}
    </div>
  );
}
