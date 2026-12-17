"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { QUOTE_DECIMALS, QUOTE_SYMBOL, VIRTUAL_TOKENS } from "@/lib/config";
import { livePrice, spotPrice } from "@/lib/curve";
import { ago, compact, date, price, quote } from "@/lib/format";
import type { TokenRow, TradeRow } from "@/lib/types";

const FRAMES = [
  { label: "1m", s: 60 },
  { label: "5m", s: 300 },
  { label: "15m", s: 900 },
  { label: "1h", s: 3600 },
  { label: "4h", s: 14_400 },
  { label: "1d", s: 86_400 },
] as const;

type Candle = { t: number; o: number; h: number; l: number; c: number; buys: number; sells: number; n: number };
type Mode = "candles" | "line";

const HEIGHT = 340;
const PAD = { top: 16, right: 74, bottom: 26, left: 0 };
// The lower band of the chart carries volume.
const VOLUME_SHARE = 0.2;
// With fewer candles than this the chart opens on the line: two candles in an empty frame say little.
const FEW_CANDLES = 3;
// The line starts a little in from the frame, so a dev buy in the launch transaction is not drawn on its edge.
const LINE_INSET = 14;
// Past this many trades the marks on the line turn into noise.
const MAX_MARKS = 40;

/** Candles only where trades happened; a quiet hour on a young curve is not a flat candle. */
function toCandles(open: number, trades: TradeRow[], frame: number): Candle[] {
  const out: Candle[] = [];
  let prev = open;
  for (const tr of trades) {
    const t = Math.floor(tr.timestamp / frame) * frame;
    let c = out[out.length - 1];
    if (!c || c.t !== t) {
      c = { t, o: prev, h: prev, l: prev, c: prev, buys: 0, sells: 0, n: 0 };
      out.push(c);
    }
    c.h = Math.max(c.h, tr.price);
    c.l = Math.min(c.l, tr.price);
    c.c = tr.price;
    const amount = Number(BigInt(tr.quote)) / 10 ** QUOTE_DECIMALS;
    if (tr.isBuy) c.buys += amount;
    else c.sells += amount;
    c.n += 1;
    prev = tr.price;
  }
  return out;
}

function defaultFrame(launchedAt: number): number {
  const span = Date.now() / 1000 - launchedAt;
  if (span <= 2 * 3600) return 60;
  if (span <= 12 * 3600) return 300;
  if (span <= 3 * 86_400) return 3600;
  return 14_400;
}

export function PriceChart({ token, trades }: { token: TokenRow; trades: TradeRow[] }) {
  const box = useRef<HTMLDivElement>(null);
  const open = spotPrice({ virtualQuote: BigInt(token.initialVirtualQuote), virtualTokens: VIRTUAL_TOKENS });
  const [width, setWidth] = useState(720);
  const [hover, setHover] = useState<number | null>(null);
  const [frame, setFrame] = useState(() => defaultFrame(token.launchedAt));
  const [mode, setMode] = useState<Mode>(() => (toCandles(open, trades, frame).length < FEW_CANDLES ? "line" : "candles"));

  useEffect(() => {
    if (!box.current) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(320, e.contentRect.width)));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);

  const now = livePrice(token);
  const candles = useMemo(() => toCandles(open, trades, frame), [open, trades, frame]);

  const innerW = width - PAD.left - PAD.right;
  const innerH = HEIGHT - PAD.top - PAD.bottom;
  const priceH = innerH * (1 - VOLUME_SHARE) - 8;
  const highs = candles.length ? candles.map((c) => c.h) : [open];
  const lows = candles.length ? candles.map((c) => c.l) : [open];
  const hi = Math.max(...highs, now, open) * 1.04;
  const lo = Math.min(...lows, now, open) * 0.96;
  const y = (p: number) => PAD.top + (1 - (p - lo) / (hi - lo || 1)) * priceH;
  const ticks = [0, 1, 2, 3].map((i) => lo + ((hi - lo) * i) / 3);

  // Candles sit in equal slots, right-aligned so the latest one is next to the
  // current-price tag however few there are.
  const slots = Math.max(candles.length + 2, 16);
  const slotW = innerW / slots;
  const first = slots - 2 - candles.length;
  const cx = (i: number) => PAD.left + slotW * (first + i + 0.5);
  const bodyW = Math.max(2, Math.min(14, slotW * 0.62));
  const maxVol = Math.max(1e-9, ...candles.map((c) => c.buys + c.sells));
  const volTop = PAD.top + innerH * (1 - VOLUME_SHARE);
  const volH = innerH * VOLUME_SHARE;

  // Line mode: price only changes on a trade, so the line steps rather than slopes. Each
  // gap between trades takes log space, so a burst on launch day is not squeezed into a
  // sliver by a quiet week after it. After the last trade the line goes dashed and
  // unfilled: nothing happened there, and a young token's chart would otherwise be one
  // big shaded box.
  const t0 = token.launchedAt;
  const lastT = trades.length ? trades[trades.length - 1].timestamp : t0;
  const lastP = trades.length ? trades[trades.length - 1].price : open;
  const t1 = Math.max(lastT, Date.now() / 1000, t0 + 60);
  const span = (s: number) => 0.15 + Math.log1p(Math.max(0, s) / 60);
  const stops = [0];
  for (let i = 0; i < trades.length; i++) {
    stops.push(stops[i] + span(trades[i].timestamp - (i ? trades[i - 1].timestamp : t0)));
  }
  const total = stops[stops.length - 1] + span(t1 - lastT);
  // 0 is the launch, k the k-th trade.
  const lx = (k: number) => PAD.left + LINE_INSET + (stops[k] / total) * (innerW - LINE_INSET);
  let path = `M ${lx(0)} ${y(open)}`;
  for (let i = 0; i < trades.length; i++) path += ` H ${lx(i + 1)} V ${y(trades[i].price)}`;
  const area = `${path} V ${PAD.top + priceH} H ${lx(0)} Z`;
  const tailFrom = lx(trades.length);
  const tail = `M ${tailFrom} ${y(lastP)} H ${PAD.left + innerW}`;
  const quiet = t1 - lastT > 3600 && PAD.left + innerW - tailFrom > 160 ? `No trades for ${ago(lastT, t1)}` : null;

  // The first date sits under the first candle when there is open frame to its left.
  const axisStart: { x: number; anchor: "start" | "end"; t: number } =
    mode === "line"
      ? { x: lx(0), anchor: "start", t: t0 }
      : first * slotW > 100
        ? { x: cx(0) + bodyW / 2, anchor: "end", t: candles[0].t }
        : { x: PAD.left, anchor: "start", t: candles[0]?.t ?? t0 };

  function onMove(e: React.MouseEvent<SVGRectElement>) {
    if (!candles.length) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const i = Math.floor((e.clientX - rect.left) / slotW) - first;
    setHover(i < 0 ? null : Math.min(candles.length - 1, i));
  }

  const h = hover === null ? null : candles[hover];
  const graduated = token.phase === "graduated";

  return (
    <div className="chart-wrap">
      <div className="chart-tools">
        <div className="tabs" role="group" aria-label="Chart type">
          <button aria-pressed={mode === "candles"} onClick={() => setMode("candles")}>
            Candles
          </button>
          <button aria-pressed={mode === "line"} onClick={() => setMode("line")}>
            Line
          </button>
        </div>
        {mode === "candles" && (
          <div className="tabs" role="group" aria-label="Candle length">
            {FRAMES.map((f) => (
              <button key={f.s} aria-pressed={frame === f.s} onClick={() => setFrame(f.s)}>
                {f.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="chart" ref={box}>
        <svg width={width} height={HEIGHT} role="img" aria-label={`Price of ${token.symbol} over time`}>
          <defs>
            <pattern id="chart-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <line x1="0" y1="0" x2="0" y2="6" stroke="var(--rule)" strokeWidth="1.2" />
            </pattern>
            <linearGradient id="chart-fade" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#fff" />
              <stop offset="1" stopColor="#fff" stopOpacity="0" />
            </linearGradient>
            <mask id="chart-fade-mask" maskContentUnits="objectBoundingBox">
              <rect width="1" height="1" fill="url(#chart-fade)" />
            </mask>
          </defs>
          <g className="grid">
            {ticks.map((v) => (
              <line key={v} x1={PAD.left} x2={PAD.left + innerW} y1={y(v)} y2={y(v)} />
            ))}
            <line x1={PAD.left} x2={PAD.left + innerW} y1={volTop} y2={volTop} className="vol-rule" />
          </g>
          <g className="axis">
            {ticks.map((v) =>
              // The current-price tag already reads at this height.
              Math.abs(y(v) - y(now)) < 16 ? null : (
                <text key={v} x={width - 4} y={y(v)} textAnchor="end" dominantBaseline="middle">
                  {price(v)}
                </text>
              ),
            )}
            <text x={axisStart.x} y={HEIGHT - 6} textAnchor={axisStart.anchor}>
              {date(axisStart.t)}
            </text>
            <text x={PAD.left + innerW} y={HEIGHT - 6} textAnchor="end">
              now
            </text>
          </g>

          {mode === "line" ? (
            <>
              <path className="area" d={area} mask="url(#chart-fade-mask)" />
              <path className="line" d={path} />
              <path className="line tail" d={tail} />
              {quiet && (
                <text className="quiet" x={(tailFrom + PAD.left + innerW) / 2} y={y(lastP) - 9} textAnchor="middle">
                  {quiet}
                </text>
              )}
              <circle className="mark launch" cx={lx(0)} cy={y(open)} r={3.5}>
                <title>Launch price {price(open)}</title>
              </circle>
              {trades.length <= MAX_MARKS &&
                trades.map((tr, i) => (
                  <circle
                    key={`${tr.tx}-${i}`}
                    className={`mark ${tr.isBuy ? "up" : "down"}`}
                    cx={lx(i + 1)}
                    cy={y(tr.price)}
                    r={3.5}
                  >
                    <title>
                      {tr.isBuy ? "Buy" : "Sell"}, {quote(BigInt(tr.quote))} {QUOTE_SYMBOL} · {date(tr.timestamp)}
                    </title>
                  </circle>
                ))}
            </>
          ) : (
            candles.map((c, i) => {
              const up = c.c >= c.o;
              const top = y(Math.max(c.o, c.c));
              const bottom = y(Math.min(c.o, c.c));
              const vol = c.buys + c.sells;
              return (
                <g key={c.t} className={`candle ${up ? "up" : "down"} ${hover === i ? "on" : ""}`}>
                  <line x1={cx(i)} x2={cx(i)} y1={y(c.h)} y2={y(c.l)} />
                  <rect x={cx(i) - bodyW / 2} y={top} width={bodyW} height={Math.max(1.5, bottom - top)} />
                  <rect
                    className="vol"
                    x={cx(i) - bodyW / 2}
                    y={volTop + volH - (vol / maxVol) * (volH - 4)}
                    width={bodyW}
                    height={(vol / maxVol) * (volH - 4)}
                  />
                </g>
              );
            })
          )}

          <g className="now-line">
            {/* On the line the price itself runs into the tag; a second, dashed line would sit on top of it. */}
            {mode === "candles" && <line x1={PAD.left} x2={PAD.left + innerW} y1={y(now)} y2={y(now)} />}
            <rect x={PAD.left + innerW + 2} y={y(now) - 9} width={PAD.right - 4} height={18} />
            <text x={PAD.left + innerW + 6} y={y(now)} dominantBaseline="middle">
              {price(now)}
            </text>
          </g>

          {mode === "candles" && (
            <rect
              x={PAD.left}
              y={0}
              width={innerW}
              height={HEIGHT}
              fill="transparent"
              onMouseMove={onMove}
              onMouseLeave={() => setHover(null)}
            />
          )}
        </svg>
        {trades.length === 0 && <div className="chart-empty">No trades yet. The curve starts here.</div>}
        {mode === "candles" && h && hover !== null && (
          <div className="tip" style={{ left: Math.min(cx(hover) + 14, width - 220) }}>
            <div>{date(h.t)}</div>
            <div>
              O {price(h.o)} · H {price(h.h)}
            </div>
            <div>
              L {price(h.l)} · C <span className={h.c >= h.o ? "buy" : "sell"}>{price(h.c)}</span>
            </div>
            <div className="muted">
              {h.n} trade{h.n === 1 ? "" : "s"} · {quote(BigInt(Math.round((h.buys + h.sells) * 10 ** QUOTE_DECIMALS)))} {QUOTE_SYMBOL}
            </div>
          </div>
        )}
      </div>
      {graduated && (
        <p className="chart-note">
          Up to graduation this is the bonding curve; after it, trades in the token&apos;s Ekubo pool. At the pool&apos;s price now the
          market cap is {compact(now * 1e9)} {QUOTE_SYMBOL}.
        </p>
      )}
    </div>
  );
}
