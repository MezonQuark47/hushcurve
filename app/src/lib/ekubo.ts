// Trading a graduated token in its Ekubo pool. The pool is the one the migrator opened
// (the migrator is its extension), and quotes come from the router's own view function,
// so the number shown is the number the swap will produce at this block.
import type { Call } from "starknet";
import { EKUBO_CORE, EKUBO_ROUTER, MIGRATOR, QUOTE, QUOTE_DECIMALS } from "./config";
import { hex, normalize, u256 } from "./felt";
import { call } from "./rpc";

const MIN_SQRT_RATIO = 18446748437148339061n;
const MAX_SQRT_RATIO = 6277100250585753475930931601400621808602321654880405518632n;
const MASK_128 = (1n << 128n) - 1n;

/** token0, token1, fee, tick_spacing, extension */
export type PoolKey = string[];

const keys = new Map<string, Promise<PoolKey>>();

export function poolKey(token: string): Promise<PoolKey> {
  const id = BigInt(token).toString(16);
  let key = keys.get(id);
  if (!key) {
    key = call(MIGRATOR, "pool_key", [token, QUOTE]);
    key.catch(() => keys.delete(id));
    keys.set(id, key);
  }
  return key;
}

function routeNode(key: PoolKey, tokenIn: string): string[] {
  // Selling token0 pushes the price down, so the limit is the floor; the other way, the ceiling.
  const limit = BigInt(tokenIn) === BigInt(key[0]) ? MIN_SQRT_RATIO : MAX_SQRT_RATIO;
  return [...key, hex(limit & MASK_128), hex(limit >> 128n), "0x0"];
}

/** How much of the other token an exact-input swap of `amountIn` returns right now. */
export async function quoteSwap(key: PoolKey, tokenIn: string, amountIn: bigint): Promise<bigint> {
  const r = (await call(EKUBO_ROUTER, "quote_swap", [...routeNode(key, tokenIn), tokenIn, hex(amountIn), "0x0"])).map(BigInt);
  const delta0 = r[1] ? -r[0] : r[0];
  const delta1 = r[3] ? -r[2] : r[2];
  // Negative is what leaves the pool towards the trader.
  const out = BigInt(tokenIn) === BigInt(key[0]) ? -delta1 : -delta0;
  return out > 0n ? out : 0n;
}

/** The router's usual sequence: pay it, swap, take at least `minOut`, take back any unused input. */
export function swapCalls(key: PoolKey, tokenIn: string, tokenOut: string, amountIn: bigint, minOut: bigint): Call[] {
  return [
    { contractAddress: tokenIn, entrypoint: "transfer", calldata: [EKUBO_ROUTER, ...u256(amountIn)] },
    { contractAddress: EKUBO_ROUTER, entrypoint: "swap", calldata: [...routeNode(key, tokenIn), tokenIn, hex(amountIn), "0x0"] },
    { contractAddress: EKUBO_ROUTER, entrypoint: "clear_minimum", calldata: [tokenOut, ...u256(minOut)] },
    { contractAddress: EKUBO_ROUTER, entrypoint: "clear", calldata: [tokenIn] },
  ];
}

/** Pool price in whole quote per whole token. */
export async function poolPrice(token: string): Promise<number> {
  const key = await poolKey(token);
  const r = await call(EKUBO_CORE, "get_pool_price", key);
  return sqrtRatioPrice(BigInt(r[0]) + (BigInt(r[1]) << 128n), BigInt(key[0]) === BigInt(token));
}

/** Ekubo's sqrt ratio as whole quote per whole token. Ekubo prices raw units, so decimals are put back. */
export function sqrtRatioPrice(sqrt: bigint, tokenIsToken0: boolean): number {
  const ratio = Number((sqrt * sqrt) >> 128n) / 2 ** 128; // token1 per token0, raw
  const raw = tokenIsToken0 ? ratio : 1 / ratio; // quote base units per token base unit
  return raw * 10 ** (18 - QUOTE_DECIMALS);
}

/** The core's `Swapped` event. A positive delta was paid into the pool, a negative one left it. */
export type PoolSwap = {
  token0: string;
  token1: string;
  extension: string;
  delta0: bigint;
  delta1: bigint;
  sqrtRatioAfter: bigint;
};

// Data layout: locker, pool key (5), swap parameters (5), delta (2 × i129), sqrt ratio
// after (u256), tick after (i129), liquidity after.
export function decodeSwapped(d: string[]): PoolSwap {
  if (d.length < 21) throw new Error("Swapped event is shorter than expected");
  const signed = (mag: string, sign: string) => (BigInt(sign) === 0n ? BigInt(mag) : -BigInt(mag));
  return {
    token0: normalize(d[1]),
    token1: normalize(d[2]),
    extension: normalize(d[5]),
    delta0: signed(d[12], d[13]),
    delta1: signed(d[14], d[15]),
    sqrtRatioAfter: BigInt(d[16]) + (BigInt(d[17]) << 128n),
  };
}
