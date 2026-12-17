import { hash } from "starknet";
import { decodeByteArray, normalize } from "./felt";

export const SELECTORS = {
  launched: hash.getSelectorFromName("Launched"),
  trade: hash.getSelectorFromName("Trade"),
  completed: hash.getSelectorFromName("Completed"),
  graduated: hash.getSelectorFromName("Graduated"),
  creatorFeesAdded: hash.getSelectorFromName("CreatorFeesAdded"),
  /** Emitted by both Ekubo's core and the PrivateSwap helper, with different layouts. */
  swapped: hash.getSelectorFromName("Swapped"),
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
  /** Part of `fee` that went to the creator. Zero on launchpads before v3. */
  creatorFee: bigint;
  tx: string;
  block: number;
};

export type PhaseEvent = { kind: "completed"; token: string; block: number };
/** `creatorFee`: the creator's share of what the curve raised beyond the pool's opening price. */
export type GraduatedEvent = { kind: "graduated"; token: string; creatorFee: bigint; block: number };
/** The creator's share of a graduated pool's Ekubo fees. */
export type CreatorFeesEvent = { kind: "creatorFees"; token: string; amount: bigint; block: number };

export type LaunchpadEvent = LaunchedEvent | TradeEvent | PhaseEvent | GraduatedEvent | CreatorFeesEvent;

const CREATOR_SHARE = 7000n;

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
      creatorFee: d[10] === undefined ? 0n : big(d[10]),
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
  if (is(selector, SELECTORS.graduated)) {
    const remainder = d[3] === undefined ? 0n : big(d[3]);
    return { kind: "graduated", token, creatorFee: (remainder * CREATOR_SHARE) / 10_000n, block };
  }
  if (is(selector, SELECTORS.creatorFeesAdded)) return { kind: "creatorFees", token, amount: big(d[0]), block };
  return null;
}
