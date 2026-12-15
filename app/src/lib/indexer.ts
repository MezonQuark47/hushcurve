// Server-side read model. Pulls launchpad events incrementally and keeps the folded
// state in memory; one Next.js server process serves every visitor from it.
import type { RpcProvider } from "starknet";
import { CURVE_SUPPLY, IS_DEPLOYED, LAUNCHPAD, LAUNCHPAD_FROM_BLOCK, POOL, VIRTUAL_TOKENS } from "./config";
import { livePrice, spotPrice } from "./curve";
import { decodeEvent, SELECTORS, type LaunchedEvent, type LaunchpadEvent, type TradeEvent } from "./events";
import { normalize } from "./felt";
import { poolPrice } from "./ekubo";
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

type Index = {
  launchpad: string;
  nextBlock: number;
  latestBlock: number;
  syncedAt: number;
  failedAt: number;
  holdingsAt: number;
  tokens: Map<string, TokenAcc>;
  trades: TradeEvent[];
};

const FRESH_MS = 5_000;
// A page that just launched a token asks for it before the regular sync has run; a
// miss is answered with a fresh pull, but no more often than this.
const MISS_MS = 1_500;
const RETRY_MS = 3_000;
const HOLDINGS_MS = 20_000;
const HOLDINGS_PARALLEL = 6;
const BLOCK_SPAN = 20_000;

const store = globalThis as unknown as { __hushIndex?: Index; __hushSync?: Promise<void> | null };

// Survives hot reloads in dev, but starts over if the launchpad address changes.
if (store.__hushIndex?.launchpad !== LAUNCHPAD) {
  store.__hushIndex = {
    launchpad: LAUNCHPAD,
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
  const keys = [[SELECTORS.launched, SELECTORS.trade, SELECTORS.completed, SELECTORS.graduated, SELECTORS.creatorFeesAdded]];

  for (let from = index.nextBlock; from <= latest; from += BLOCK_SPAN) {
    const to = Math.min(latest, from + BLOCK_SPAN - 1);
    // A span is folded only once every page of it has arrived. Folding page by page
    // and failing halfway would fold the first pages twice on the next attempt.
    const span: LaunchpadEvent[] = [];
    let continuation: string | undefined;
    do {
      const page = await p.getEvents({
        address: LAUNCHPAD,
        from_block: { block_number: from },
        to_block: { block_number: to },
        keys,
        chunk_size: 1000,
        continuation_token: continuation,
      });
      for (const raw of page.events) {
        const event = safeDecode(raw);
        if (event) span.push(event);
      }
      continuation = page.continuation_token;
    } while (continuation);
    for (const event of span) fold(event);
    index.nextBlock = to + 1;
  }

  index.latestBlock = latest;
  index.syncedAt = Date.now();
  if (Date.now() - index.holdingsAt > HOLDINGS_MS) await refreshHoldings();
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

function fold(event: LaunchpadEvent) {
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
    acc.trades += 1;
    if (event.private) acc.privateTrades += 1;
    acc.volume += event.quote;
    acc.lastTradeAt = event.timestamp;
    acc.creatorEarned += event.creatorFee;
    index.trades.push(event);
    return;
  }

  if (event.kind === "creatorFees") {
    acc.creatorEarned += event.amount;
    return;
  }
  if (event.kind === "graduated") acc.creatorEarned += event.creatorFee;
  acc.phase = event.kind === "completed" ? "complete" : "graduated";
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
  await Promise.all(Array.from({ length: HOLDINGS_PARALLEL }, worker));
  index.holdingsAt = Date.now();
}

/** Price after the last trade at or before `at`, or the launch price if there was none. */
function priceAt(token: string, launch: LaunchedEvent, at: number): number {
  for (let i = index.trades.length - 1; i >= 0; i--) {
    const t = index.trades[i];
    if (t.timestamp <= at && t.token === token) return spotPrice({ virtualQuote: t.virtualQuote, virtualTokens: t.virtualTokens });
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

function tradeRow(t: TradeEvent): TradeRow {
  return {
    token: t.token,
    symbol: index.tokens.get(t.token)?.launch.symbol ?? "",
    trader: t.trader,
    private: t.private,
    isBuy: t.isBuy,
    quote: t.quote.toString(),
    tokens: t.tokens.toString(),
    fee: t.fee.toString(),
    virtualQuote: t.virtualQuote.toString(),
    virtualTokens: t.virtualTokens.toString(),
    tokensLeft: t.tokensLeft.toString(),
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
