import { QUOTE_DECIMALS } from "./config";

/** A typed amount in base units. Tokens and STRK have 18 decimals; the quote may have fewer. */
export function toUnits(value: string, decimals = 18): bigint | null {
  const v = value.trim().replace(/,/g, "");
  if (!/^\d*\.?\d*$/.test(v) || v === "" || v === ".") return null;
  const [whole, frac = ""] = v.split(".");
  if (frac.length > decimals) return null;
  return BigInt(whole || "0") * 10n ** BigInt(decimals) + BigInt(frac.padEnd(decimals, "0") || "0");
}

export function fromUnits(value: bigint, digits = 4, decimals = 18): string {
  const one = 10n ** BigInt(decimals);
  const negative = value < 0n;
  const v = negative ? -value : value;
  const whole = v / one;
  const frac = v % one;
  if (digits === 0 || frac === 0n) return (negative ? "-" : "") + whole.toLocaleString("en-US");
  const fracStr = frac.toString().padStart(decimals, "0").slice(0, digits).replace(/0+$/, "");
  return (negative ? "-" : "") + whole.toLocaleString("en-US") + (fracStr ? "." + fracStr : "");
}

/**
 * What an amount field keeps of a keystroke or a paste: digits and one decimal point.
 * A single comma is a decimal comma ("1,5"); next to a point, or repeated, commas
 * separate thousands ("2,757.18").
 */
export function amountInput(value: string): string {
  const commas = (value.match(/,/g) ?? []).length;
  const v = (value.includes(".") || commas > 1 ? value.replace(/,/g, "") : value.replace(",", ".")).replace(/[^\d.]/g, "");
  const dot = v.indexOf(".");
  return dot === -1 ? v : v.slice(0, dot + 1) + v.slice(dot + 1).replace(/\./g, "");
}

export const toQuote = (value: string) => toUnits(value, QUOTE_DECIMALS);
export const fromQuote = (value: bigint, digits = 4) => fromUnits(value, digits, QUOTE_DECIMALS);

/** 41_200_000 tokens -> "41.2M". */
export function compact(value: bigint | number, digits = 1): string {
  const n = typeof value === "bigint" ? Number(value / 10n ** 14n) / 1e4 : value;
  const abs = Math.abs(n);
  const fmt = (x: number, s: string) => `${x.toFixed(digits).replace(/\.0+$/, "")}${s}`;
  if (abs >= 1e9) return fmt(n / 1e9, "B");
  if (abs >= 1e6) return fmt(n / 1e6, "M");
  if (abs >= 1e3) return fmt(n / 1e3, "K");
  if (abs >= 1) return n.toFixed(abs >= 100 ? 0 : 2).replace(/\.00$/, "");
  return n.toPrecision(2);
}

function amount(value: bigint, decimals: number, digits: number): string {
  // Keep six decimals of precision before handing the number to floating point.
  const kept = Math.min(decimals, 6);
  const n = Number(value / 10n ** BigInt(decimals - kept)) / 10 ** kept;
  if (n === 0) return "0";
  if (n < 0.01) return n.toPrecision(2);
  return n.toLocaleString("en-US", { maximumFractionDigits: digits });
}

/** An amount of STRK (or any 18-decimal token) for display. */
export function strk(value: bigint, digits = 2): string {
  return amount(value, 18, digits);
}

/** An amount of the quote token the curves are priced in, for display. */
export function quote(value: bigint, digits = 2): string {
  return amount(value, QUOTE_DECIMALS, digits);
}

const SUBSCRIPT = "₀₁₂₃₄₅₆₇₈₉";

/** Prices are tiny on a fresh curve: 0.0000000732 reads as 0.0₇732. */
export function price(value: number): string {
  if (value === 0) return "0";
  if (value >= 1) return value.toFixed(4);
  const zeros = Math.max(0, -Math.floor(Math.log10(value)) - 1);
  if (zeros >= 4) {
    const count = [...String(zeros)].map((d) => SUBSCRIPT[Number(d)]).join("");
    return `0.0${count}${Math.round(value * 10 ** (zeros + 3))}`;
  }
  return value.toPrecision(3);
}

/** Whether a fraction shows as zero at this many decimals, and so moves neither up nor down. */
export function isFlat(value: number, digits = 1): boolean {
  return Number((value * 100).toFixed(digits)) === 0;
}

export function percent(value: number, digits = 1): string {
  // A tiny negative would print as -0.0%, a loss that is not there.
  return `${(isFlat(value, digits) ? 0 : value * 100).toFixed(digits)}%`;
}

/** A change with its sign: "+4.2%", "−1.0%", and a plain "0.0%" when it rounds away. */
export function signedPercent(value: number, digits = 1): string {
  if (isFlat(value, digits)) return percent(0, digits);
  return `${value > 0 ? "+" : "−"}${percent(Math.abs(value), digits)}`;
}

/** A share of supply in whole percent, without rounding a small holding down to nothing. */
export function supplyShare(value: number): string {
  if (value <= 0) return "0%";
  if (value < 0.01) return "<1%";
  if (value > 0.99 && value < 1) return ">99%";
  return percent(value, 0);
}

export function shortAddress(address: string): string {
  const a = "0x" + BigInt(address).toString(16);
  return `${a.slice(0, 6)}…${a.slice(-4)}`;
}

export function ago(timestamp: number, now = Date.now() / 1000): string {
  const s = Math.max(0, Math.floor(now - timestamp));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

export function date(timestamp: number): string {
  return new Date(timestamp * 1000).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}
