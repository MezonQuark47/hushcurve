import { hash } from "starknet";
import { decodeByteArray, normalize } from "./felt";

export const SELECTORS = {
  launched: hash.getSelectorFromName("Launched"),
  trade: hash.getSelectorFromName("Trade"),
  completed: hash.getSelectorFromName("Completed"),
  graduated: hash.getSelectorFromName("Graduated"),
};

type Raw = { keys: string[]; data: string[]; block_number?: number; transaction_hash: string };

export type LaunchedEvent = {
  kind: "launched";
  token: string;
  creator: string | null;
  private: boolean;
  name: string;
  symbol: string;
  image: string;
  virtualQuote: bigint;
  virtualTokens: bigint;
  timestamp: number;
  tx: string;
  block: number;
};

export type TradeEvent = {
  kind: "trade";
  token: string;
  trader: string | null;
  private: boolean;
  isBuy: boolean;
  quote: bigint;
  tokens: bigint;
  fee: bigint;
  virtualQuote: bigint;
  virtualTokens: bigint;
  tokensLeft: bigint;
  timestamp: number;
  tx: string;
  block: number;
};

export type PhaseEvent = { kind: "completed" | "graduated"; token: string; block: number };

export type LaunchpadEvent = LaunchedEvent | TradeEvent | PhaseEvent;

const is = (a: string, b: string) => BigInt(a) === BigInt(b);
const big = (v: string) => BigInt(v);
const flag = (v: string) => BigInt(v) === 1n;
const party = (v: string) => (BigInt(v) === 0n ? null : normalize(v));

export function decodeEvent(e: Raw): LaunchpadEvent | null {
  const [selector, tokenKey] = e.keys;
  if (!selector || !tokenKey) return null;
  const token = normalize(tokenKey);
  const block = e.block_number ?? 0;
  const d = e.data;

  if (is(selector, SELECTORS.trade)) {
    return {
      kind: "trade",
      token,
      trader: party(d[0]),
      private: flag(d[1]),
      isBuy: flag(d[2]),
      quote: big(d[3]),
      tokens: big(d[4]),
      fee: big(d[5]),
      virtualQuote: big(d[6]),
      virtualTokens: big(d[7]),
      tokensLeft: big(d[8]),
      timestamp: Number(big(d[9])),
      tx: e.transaction_hash,
      block,
    };
  }

  if (is(selector, SELECTORS.launched)) {
    const name = decodeByteArray(d, 2);
    const symbol = decodeByteArray(d, name.next);
    const image = decodeByteArray(d, symbol.next);
    const rest = image.next;
    return {
      kind: "launched",
      token,
      creator: party(d[0]),
      private: flag(d[1]),
      name: name.value,
      symbol: symbol.value,
      image: image.value,
      virtualQuote: big(d[rest]),
      virtualTokens: big(d[rest + 1]),
      timestamp: Number(big(d[rest + 2])),
      tx: e.transaction_hash,
      block,
    };
  }

  if (is(selector, SELECTORS.completed)) return { kind: "completed", token, block };
  if (is(selector, SELECTORS.graduated)) return { kind: "graduated", token, block };
  return null;
}
