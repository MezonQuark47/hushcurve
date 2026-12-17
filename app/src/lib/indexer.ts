// Server-side read model. Pulls launchpad events, and swaps in graduated pools,
// incrementally and keeps the folded state in memory; one Next.js server process
// serves every visitor from it.
import type { RpcProvider } from "starknet";
import {
  CURVE_SUPPLY,
  EKUBO_CORE,
  IS_DEPLOYED,
  LAUNCHPAD,
  LAUNCHPAD_FROM_BLOCK,
  MIGRATOR,
  POOL,
  QUOTE,
  SWAP_HELPER,
  VIRTUAL_TOKENS,
} from "./config";
import { livePrice, spotPrice } from "./curve";
import { decodeEvent, SELECTORS, type LaunchedEvent, type LaunchpadEvent } from "./events";
import { normalize } from "./felt";
import { decodeSwapped, poolPrice, sqrtRatioPrice } from "./ekubo";
import { cidOf } from "./images";
import { allProviders, balanceOf } from "./rpc";
import { cleanLabel } from "./text";
import type { Feed, Phase, TokenDetail, TokenRow, TradeRow } from "./types";

type TokenAcc = {
  launch: LaunchedEvent;
  virtualQuote: bigint;
  virtualTokens: bigint;
  tokensLeft: bigint;
  phase: Phase;
  trades: number;
  privateTrades: number;
  volume: bigint;
  lastTradeAt: number | null;
  poolHeld: bigint | null;
  dexPrice: number | null;
  creatorEarned: bigint;
};

/** A trade on the curve or, after graduation, in the token's Ekubo pool. */
type Fill = {
  token: string;
  trader: string | null;
  private: boolean;
  isBuy: boolean;
  quote: bigint;
  tokens: bigint;
  price: number;
  venue: TradeRow["venue"];
  timestamp: number;
  tx: string;
  block: number;
};

type PoolTrade = { kind: "poolTrade"; token: string; fill: Fill };
type Step = LaunchpadEvent | PoolTrade;
/** An emitted event with its place in the chain. starknet.js still types the position fields as optional. */
type Emitted = {
  keys: string[];
  data: string[];
  transaction_hash: string;
  block_number: number;
  transaction_index: number;
  event_index: number;
};

type Index = {
  launchpad: string;
  schema: number;
  nextBlock: number;
  latestBlock: number;
  syncedAt: number;
  failedAt: number;
  holdingsAt: number;
  tokens: Map<string, TokenAcc>;
  trades: Fill[];
};

const SCHEMA = 2;
const FRESH_MS = 5_000;
// A page that just launched a token asks for it before the regular sync has run; a
// miss is answered with a fresh pull, but no more often than this.
const MISS_MS = 1_500;
const RETRY_MS = 3_000;
const HOLDINGS_MS = 20_000;
const PARALLEL = 6;
const BLOCK_SPAN = 20_000;

const LAUNCHPAD_KEYS = [
  [SELECTORS.launched, SELECTORS.trade, SELECTORS.completed, SELECTORS.graduated, SELECTORS.creatorFeesAdded],
];
const SWAPPED_KEYS = [[SELECTORS.swapped]];
const WATCH_POOLS = BigInt(MIGRATOR || 0) !== 0n;
const WATCH_HELPER = BigInt(SWAP_HELPER || 0) !== 0n;

const store = globalThis as unknown as { __hushIndex?: Index; __hushSync?: Promise<void> | null };

// Survives hot reloads in dev, but starts over if the launchpad or the index layout changes.
if (store.__hushIndex?.launchpad !== LAUNCHPAD || store.__hushIndex.schema !== SCHEMA) {
  store.__hushIndex = {
    launchpad: LAUNCHPAD,
    schema: SCHEMA,
    nextBlock: LAUNCHPAD_FROM_BLOCK,
    latestBlock: 0,
    syncedAt: 0,
    failedAt: 0,
    holdingsAt: 0,
    tokens: new Map(),
    trades: [],
  };
}
const index: Index = store.__hushIndex;

/**
 * Brings the index up to date. When the chain cannot be reached and something was read
 * before, the last good state is served rather than an error.
 */
async function sync(fresh = FRESH_MS): Promise<void> {
  const now = Date.now();
  if (now - index.syncedAt < fresh) return;
  if (now - index.failedAt < RETRY_MS && index.syncedAt > 0) return;
  store.__hushSync ??= pullFromAny().finally(() => {
    store.__hushSync = null;
  });
  try {
    await store.__hushSync;
  } catch (err) {
    index.failedAt = Date.now();
    if (index.syncedAt === 0) throw err;
  }
}

/** One endpoint per pull: block heights and continuation tokens do not carry across providers. */
async function pullFromAny(): Promise<void> {
  let last: unknown;
  for (const p of allProviders()) {
    try {
      await pull(p);
      return;
    } catch (err) {
      last = err;
    }
  }
  throw last;
}

async function pull(p: RpcProvider) {
  const latest = await p.getBlockNumber();
  if (!IS_DEPLOYED) {
    index.latestBlock = latest;
    index.syncedAt = Date.now();
    return;
  }

  for (let from = index.nextBlock; from <= latest; from += BLOCK_SPAN) {
    const to = Math.min(latest, from + BLOCK_SPAN - 1);
    // A span is folded only once all of it has arrived. Folding page by page and failing
    // halfway would fold the first pages twice on the next attempt.
    const [launchpad, swaps, helped] = await Promise.all([
      eventsIn(p, LAUNCHPAD, LAUNCHPAD_KEYS, from, to),
      WATCH_POOLS ? eventsIn(p, EKUBO_CORE, SWAPPED_KEYS, from, to) : [],
      WATCH_HELPER ? eventsIn(p, SWAP_HELPER, SWAPPED_KEYS, from, to) : [],
    ]);

    const steps: { at: Emitted; step: Step }[] = [];
    for (const raw of launchpad) {
      const event = safeDecode(raw);
      if (event) steps.push({ at: raw, step: event });
    }
    const privateTxs = new Set(helped.map((e) => normalize(e.transaction_hash)));
    steps.push(...(await poolTrades(p, swaps, privateTxs)));

    // Curve and pool events come from separate queries; fold them in chain order.
    steps.sort((a, b) => chainOrder(a.at, b.at));
    for (const { step } of steps) fold(step);
    index.nextBlock = to + 1;
  }

  index.latestBlock = latest;
  index.syncedAt = Date.now();
  if (Date.now() - index.holdingsAt > HOLDINGS_MS) await refreshHoldings();
}

function chainOrder(a: Emitted, b: Emitted): number {
  return a.block_number - b.block_number || a.transaction_index - b.transaction_index || a.event_index - b.event_index;
}

async function eventsIn(p: RpcProvider, address: string, keys: string[][], from: number, to: number): Promise<Emitted[]> {
  const out: Emitted[] = [];
  let continuation: string | undefined;
  do {
    const page = await p.getEvents({
      address,
      from_block: { block_number: from },
      to_block: { block_number: to },
      keys,
      chunk_size: 1000,
      continuation_token: continuation,
    });
    for (const e of page.events) {
      const at = e as Partial<Pick<Emitted, "transaction_index" | "event_index">>;
      out.push({
        keys: e.keys,
        data: e.data,
        transaction_hash: e.transaction_hash,
        block_number: e.block_number ?? 0,
        transaction_index: at.transaction_index ?? 0,
        event_index: at.event_index ?? 0,
      });
    }
    continuation = page.continuation_token;
  } while (continuation);
  return out;
}

/** A launch with a malformed name or a layout this version does not know is skipped, not fatal. */
function safeDecode(raw: Parameters<typeof decodeEvent>[0]): LaunchpadEvent | null {
  try {
    return decodeEvent(raw);
  } catch (err) {
    console.warn("indexer: skipped an event it could not read", raw.transaction_hash, err);
    return null;
  }
}

/**
 * Swaps in the Ekubo pools this launchpad's migrator opened. The core's `Swapped` event has
 * no indexed fields, so every swap on the core is read and the rest are dropped here. The
 * event carries neither a time nor a wallet: the block gives the first, the transaction's
 * sender the second, unless the PrivateSwap helper ran in the same transaction.
 */
async function poolTrades(
  p: RpcProvider,
  raws: Emitted[],
  privateTxs: Set<string>,
): Promise<{ at: Emitted; step: PoolTrade }[]> {
  const ours = raws.flatMap((raw) => {
    try {
      const swap = decodeSwapped(raw.data);
      if (BigInt(swap.extension) !== BigInt(MIGRATOR)) return [];
      const tokenIs0 = BigInt(swap.token1) === BigInt(QUOTE);
      if (!tokenIs0 && BigInt(swap.token0) !== BigInt(QUOTE)) return [];
      return [{ raw, swap, tokenIs0, tx: normalize(raw.transaction_hash) }];
    } catch {
      return [];
    }
  });
  if (ours.length === 0) return [];

  const times = new Map<number, number>();
  const senders = new Map<string, string | null>();
  await bounded([...new Set(ours.map((s) => s.raw.block_number))], async (block) => {
    times.set(block, (await p.getBlockWithTxHashes(block)).timestamp);
  });
  await bounded([...new Set(ours.filter((s) => !privateTxs.has(s.tx)).map((s) => s.tx))], async (tx) => {
    const t = await p.getTransactionByHash(tx);
    senders.set(tx, "sender_address" in t ? normalize(t.sender_address) : null);
  });

  return ours.map(({ raw, swap, tokenIs0, tx }) => {
    const token = tokenIs0 ? swap.token0 : swap.token1;
    const quoteDelta = tokenIs0 ? swap.delta1 : swap.delta0;
    const tokenDelta = tokenIs0 ? swap.delta0 : swap.delta1;
    const hidden = privateTxs.has(tx);
    const fill: Fill = {
      token,
      trader: hidden ? null : (senders.get(tx) ?? null),
      private: hidden,
      isBuy: quoteDelta > 0n,
      quote: quoteDelta < 0n ? -quoteDelta : quoteDelta,
      tokens: tokenDelta < 0n ? -tokenDelta : tokenDelta,
      price: sqrtRatioPrice(swap.sqrtRatioAfter, tokenIs0),
      venue: "ekubo",
      timestamp: times.get(raw.block_number) ?? 0,
      tx: raw.transaction_hash,
      block: raw.block_number,
    };
    return { at: raw, step: { kind: "poolTrade", token, fill } };
  });
}

async function bounded<T>(items: T[], fn: (item: T) => Promise<void>) {
  const queue = [...items];
  const worker = async () => {
    for (let next = queue.shift(); next !== undefined; next = queue.shift()) await fn(next);
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, queue.length) }, worker));
}

function fold(event: Step) {
  if (event.kind === "launched") {
    if (index.tokens.has(event.token)) return;
    const name = cleanLabel(event.name);
    const symbol = cleanLabel(event.symbol);
    if (!name || !symbol) return;
    index.tokens.set(event.token, {
      launch: { ...event, name, symbol },
      virtualQuote: event.virtualQuote,
      virtualTokens: event.virtualTokens,
      tokensLeft: CURVE_SUPPLY,
      phase: "trading",
      trades: 0,
      privateTrades: 0,
      volume: 0n,
      lastTradeAt: null,
      poolHeld: null,
      dexPrice: null,
      creatorEarned: 0n,
    });
    return;
  }

  const acc = index.tokens.get(event.token);
  if (!acc) return;

  if (event.kind === "trade") {
    acc.virtualQuote = event.virtualQuote;
    acc.virtualTokens = event.virtualTokens;
    acc.tokensLeft = event.tokensLeft;
    acc.creatorEarned += event.creatorFee;
    record(acc, {
      token: event.token,
      trader: event.trader,
      private: event.private,
      isBuy: event.isBuy,
      quote: event.quote,
      tokens: event.tokens,
      price: spotPrice(event),
      venue: "curve",
      timestamp: event.timestamp,
      tx: event.tx,
      block: event.block,
    });
    return;
  }

  if (event.kind === "poolTrade") {
    acc.dexPrice = event.fill.price;
    record(acc, event.fill);
    return;
  }

  if (event.kind === "creatorFees") {
    acc.creatorEarned += event.amount;
    return;
  }
  if (event.kind === "graduated") acc.creatorEarned += event.creatorFee;
  acc.phase = event.kind === "completed" ? "complete" : "graduated";
}

function record(acc: TokenAcc, fill: Fill) {
  acc.trades += 1;
  if (fill.private) acc.privateTrades += 1;
  acc.volume += fill.quote;
  acc.lastTradeAt = fill.timestamp;
  index.trades.push(fill);
}

async function refreshHoldings() {
  const queue = [...index.tokens.entries()];
  // A handful at a time, so a board full of launches does not trip the RPC's rate limit.
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [address, acc] = next;
      try {
        acc.poolHeld = await balanceOf(address, POOL);
        if (acc.phase === "graduated") acc.dexPrice = await poolPrice(address);
      } catch {
        // keep the last known value
      }
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  index.holdingsAt = Date.now();
}

/** Price after the last trade at or before `at`, or the launch price if there was none. */
function priceAt(token: string, launch: LaunchedEvent, at: number): number {
  for (let i = index.trades.length - 1; i >= 0; i--) {
    const t = index.trades[i];
    if (t.timestamp <= at && t.token === token) return t.price;
  }
  return spotPrice({ virtualQuote: launch.virtualQuote, virtualTokens: VIRTUAL_TOKENS });
}

function tokenRow(address: string, acc: TokenAcc): TokenRow {
  const l = acc.launch;
  const now = livePrice({
    phase: acc.phase,
    dexPrice: acc.dexPrice,
    virtualQuote: acc.virtualQuote.toString(),
    virtualTokens: acc.virtualTokens.toString(),
  });
  const before = priceAt(address, l, Date.now() / 1000 - 86_400);
  return {
    address,
    name: l.name,
    symbol: l.symbol,
    image: l.image,
    creator: l.creator,
    privateLaunch: l.private,
    launchedAt: l.timestamp,
    initialVirtualQuote: l.virtualQuote.toString(),
    virtualQuote: acc.virtualQuote.toString(),
    virtualTokens: acc.virtualTokens.toString(),
    tokensLeft: acc.tokensLeft.toString(),
    realQuote: (acc.virtualQuote - l.virtualQuote).toString(),
    phase: acc.phase,
    trades: acc.trades,
    privateTrades: acc.privateTrades,
    volume: acc.volume.toString(),
    lastTradeAt: acc.lastTradeAt,
    poolHeld: acc.poolHeld === null ? null : acc.poolHeld.toString(),
    dexPrice: acc.dexPrice,
    creatorEarned: acc.creatorEarned.toString(),
    change24h: before > 0 ? now / before - 1 : 0,
    volume24h: volumeSince(address, Date.now() / 1000 - 86_400).toString(),
  };
}

function volumeSince(token: string, since: number): bigint {
  let total = 0n;
  for (let i = index.trades.length - 1; i >= 0 && index.trades[i].timestamp >= since; i--) {
    if (index.trades[i].token === token) total += index.trades[i].quote;
  }
  return total;
}

function tradeRow(t: Fill): TradeRow {
  return {
    token: t.token,
    symbol: index.tokens.get(t.token)?.launch.symbol ?? "",
    trader: t.trader,
    private: t.private,
    isBuy: t.isBuy,
    quote: t.quote.toString(),
    tokens: t.tokens.toString(),
    price: t.price,
    venue: t.venue,
    timestamp: t.timestamp,
    tx: t.tx,
    block: t.block,
  };
}

export async function getFeed(): Promise<Feed> {
  await sync();
  const tokens = [...index.tokens.entries()]
    .map(([address, acc]) => tokenRow(address, acc))
    .sort((a, b) => b.launchedAt - a.launchedAt);
  const trades = index.trades.slice(-80).reverse().map(tradeRow);
  return { deployed: IS_DEPLOYED, latestBlock: index.latestBlock, tokens, trades };
}

export async function getToken(address: string): Promise<TokenDetail | null> {
  await sync();
  const key = normalize(address);
  if (!index.tokens.has(key)) await sync(MISS_MS);
  const acc = index.tokens.get(key);
  if (!acc) return null;
  const trades = index.trades.filter((t) => t.token === key).map(tradeRow);
  return { token: tokenRow(key, acc), trades };
}

/** Whether some token on this launchpad uses this image. The image proxy serves nothing else. */
export async function isTokenImage(cid: string): Promise<boolean> {
  const known = () => [...index.tokens.values()].some((acc) => cidOf(acc.launch.image) === cid);
  if (known()) return true;
  await sync();
  return known();
}
