// Mirrors contracts/src/curve.cairo exactly, so previews match what the chain charges.
import { BPS, CURVE_SUPPLY, LP_RESERVE, QUOTE_DECIMALS, TOTAL_SUPPLY, VIRTUAL_TOKENS } from "./config";

/**
 * Whether a sold-out curve raises more than its pool takes at the last price. It does with
 * 800M/200M; pump.fun's 793.1M/206.9M lands 0.007% short, so all of it goes into the pool.
 * The ratio does not depend on the virtual quote.
 */
export const GRADUATION_SURPLUS = CURVE_SUPPLY * (VIRTUAL_TOKENS - CURVE_SUPPLY) > LP_RESERVE * VIRTUAL_TOKENS;

export type CurveState = {
  virtualQuote: bigint;
  virtualTokens: bigint;
  realQuote: bigint;
  tokensLeft: bigint;
};

export type BuyFill = { tokensOut: bigint; quoteNet: bigint; fee: bigint; refund: bigint; completes: boolean };
export type SellFill = { quoteOut: bigint; quoteGross: bigint; fee: bigint };

const mulDiv = (a: bigint, b: bigint, c: bigint) => (a * b) / c;
const mulDivUp = (a: bigint, b: bigint, c: bigint) => (a * b + c - 1n) / c;

export function quoteBuy(c: CurveState, quoteIn: bigint, feeBps: bigint): BuyFill | null {
  if (quoteIn <= 0n) return null;
  const fee = mulDiv(quoteIn, feeBps, BPS);
  const net = quoteIn - fee;
  const out = mulDiv(c.virtualTokens, net, c.virtualQuote + net);
  if (out < c.tokensLeft) {
    if (out === 0n) return null;
    return { tokensOut: out, quoteNet: net, fee, refund: 0n, completes: false };
  }
  const last = c.tokensLeft;
  const needed = mulDivUp(c.virtualQuote, last, c.virtualTokens - last);
  let gross = mulDivUp(needed, BPS, BPS - feeBps);
  if (gross > quoteIn) gross = quoteIn;
  return { tokensOut: last, quoteNet: needed, fee: gross - needed, refund: quoteIn - gross, completes: true };
}

export function quoteSell(c: CurveState, tokensIn: bigint, feeBps: bigint): SellFill | null {
  if (tokensIn <= 0n || c.tokensLeft + tokensIn > CURVE_SUPPLY) return null;
  let gross = mulDiv(c.virtualQuote, tokensIn, c.virtualTokens + tokensIn);
  if (gross > c.realQuote) gross = c.realQuote;
  const fee = mulDiv(gross, feeBps, BPS);
  const out = gross - fee;
  if (out <= 0n) return null;
  return { quoteOut: out, quoteGross: gross, fee };
}

/** Quote needed to buy every token still on the curve, fee included. */
export function quoteToComplete(c: CurveState, feeBps: bigint): bigint {
  if (c.tokensLeft === 0n) return 0n;
  const needed = mulDivUp(c.virtualQuote, c.tokensLeft, c.virtualTokens - c.tokensLeft);
  return mulDivUp(needed, BPS, BPS - feeBps);
}

/**
 * Spot price in whole quote per whole token, as a float for display. Reserves are in
 * base units: 18 decimals for the token, QUOTE_DECIMALS for the quote.
 */
export function spotPrice(c: Pick<CurveState, "virtualQuote" | "virtualTokens">): number {
  if (c.virtualTokens === 0n) return 0;
  return Number((c.virtualQuote * 10n ** BigInt(36 - QUOTE_DECIMALS)) / c.virtualTokens) / 1e18;
}

export function marketCap(c: Pick<CurveState, "virtualQuote" | "virtualTokens">): number {
  return spotPrice(c) * Number(TOTAL_SUPPLY / 10n ** 18n);
}

/** Live price in quote per token: the Ekubo pool's once a token has graduated, the curve's before. */
export function livePrice(t: { phase: string; dexPrice: number | null; virtualQuote: string; virtualTokens: string }): number {
  if (t.phase === "graduated" && t.dexPrice !== null) return t.dexPrice;
  return spotPrice({ virtualQuote: BigInt(t.virtualQuote), virtualTokens: BigInt(t.virtualTokens) });
}

export function liveMarketCap(t: Parameters<typeof livePrice>[0]): number {
  return livePrice(t) * Number(TOTAL_SUPPLY / 10n ** 18n);
}

/** Share of circulating supply held inside the STRK20 pool, i.e. by nobody anyone can name. */
export function hiddenShare(t: { poolHeld: string | null; tokensLeft: string }): number | null {
  if (t.poolHeld === null) return null;
  const circulating = CURVE_SUPPLY - BigInt(t.tokensLeft);
  if (circulating <= 0n) return 0;
  return Number((BigInt(t.poolHeld) * 10_000n) / circulating) / 10_000;
}

export function progress(tokensLeft: bigint): number {
  return Number(((CURVE_SUPPLY - tokensLeft) * 10_000n) / CURVE_SUPPLY) / 10_000;
}

/** Same opening tax as the contract: starts at `startBps`, falls linearly to `baseBps`. */
export function feeAt(
  cfg: { feeBps: bigint; snipeWindow: number; snipeStartBps: bigint },
  launchedAt: number,
  now: number,
): bigint {
  const { feeBps: base, snipeWindow: window, snipeStartBps: start } = cfg;
  if (window === 0 || start <= base || now >= launchedAt + window) return base;
  const elapsed = BigInt(Math.max(0, Math.floor(now - launchedAt)));
  return start - ((start - base) * elapsed) / BigInt(window);
}

export function afterBuy(c: CurveState, fill: BuyFill): CurveState {
  return {
    virtualQuote: c.virtualQuote + fill.quoteNet,
    virtualTokens: c.virtualTokens - fill.tokensOut,
    realQuote: c.realQuote + fill.quoteNet,
    tokensLeft: c.tokensLeft - fill.tokensOut,
  };
}

export function afterSell(c: CurveState, tokensIn: bigint, fill: SellFill): CurveState {
  return {
    virtualQuote: c.virtualQuote - fill.quoteGross,
    virtualTokens: c.virtualTokens + tokensIn,
    realQuote: c.realQuote - fill.quoteGross,
    tokensLeft: c.tokensLeft + tokensIn,
  };
}

export function priceMove(before: CurveState, after: CurveState): number {
  const p0 = spotPrice(before);
  return p0 === 0 ? 0 : spotPrice(after) / p0 - 1;
}
