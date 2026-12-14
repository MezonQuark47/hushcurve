// Server-side read model. Pulls launchpad events incrementally and keeps the folded
// state in memory; one Next.js server process serves every visitor from it.
import { CURVE_SUPPLY, IS_DEPLOYED, LAUNCHPAD, LAUNCHPAD_FROM_BLOCK, POOL } from "./config";
import { decodeEvent, SELECTORS, type LaunchedEvent, type TradeEvent } from "./events";
import { normalize } from "./felt";
import { balanceOf, withProvider } from "./rpc";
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
};

type Index = {
  launchpad: string;
  nextBlock: number;
  latestBlock: number;
  syncedAt: number;
  holdingsAt: number;
  tokens: Map<string, TokenAcc>;
  trades: TradeEvent[];
};

const FRESH_MS = 5_000;
const HOLDINGS_MS = 20_000;
const BLOCK_SPAN = 20_000;

const store = globalThis as unknown as { __hushIndex?: Index; __hushSync?: Promise<void> | null };

// Survives hot reloads in dev, but starts over if the launchpad address changes.
if (store.__hushIndex?.launchpad !== LAUNCHPAD) {
  store.__hushIndex = {
    launchpad: LAUNCHPAD,
    nextBlock: LAUNCHPAD_FROM_BLOCK,
    latestBlock: 0,
    syncedAt: 0,
    holdingsAt: 0,
    tokens: new Map(),
    trades: [],
  };
}
const index: Index = store.__hushIndex;

async function sync(): Promise<void> {
  if (Date.now() - index.syncedAt < FRESH_MS) return;
  if (!IS_DEPLOYED) {
    index.latestBlock = await withProvider((p) => p.getBlockNumber());
    index.syncedAt = Date.now();
    return;
  }
  store.__hushSync ??= pull().finally(() => {
    store.__hushSync = null;
  });
  await store.__hushSync;
}

async function pull() {
  const latest = await withProvider((p) => p.getBlockNumber());
  const keys = [[SELECTORS.launched, SELECTORS.trade, SELECTORS.completed, SELECTORS.graduated]];

  for (let from = index.nextBlock; from <= latest; from += BLOCK_SPAN) {
    const to = Math.min(latest, from + BLOCK_SPAN - 1);
    let continuation: string | undefined;
    do {
      const page = await withProvider((p) =>
        p.getEvents({
          address: LAUNCHPAD,
          from_block: { block_number: from },
          to_block: { block_number: to },
          keys,
          chunk_size: 1000,
          continuation_token: continuation,
        }),
      );
      for (const raw of page.events) fold(raw);
      continuation = page.continuation_token;
    } while (continuation);
    index.nextBlock = to + 1;
  }

  index.latestBlock = latest;
  index.syncedAt = Date.now();
  if (Date.now() - index.holdingsAt > HOLDINGS_MS) await refreshHoldings();
}

function fold(raw: Parameters<typeof decodeEvent>[0]) {
  const event = decodeEvent(raw);
  if (!event) return;

  if (event.kind === "launched") {
    index.tokens.set(event.token, {
      launch: event,
      virtualQuote: event.virtualQuote,
      virtualTokens: event.virtualTokens,
      tokensLeft: CURVE_SUPPLY,
      phase: "trading",
      trades: 0,
      privateTrades: 0,
      volume: 0n,
      lastTradeAt: null,
      poolHeld: null,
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
    index.trades.push(event);
    return;
  }

  acc.phase = event.kind === "completed" ? "complete" : "graduated";
}

async function refreshHoldings() {
  const entries = [...index.tokens.entries()];
  await Promise.all(
    entries.map(async ([address, acc]) => {
      try {
        acc.poolHeld = await balanceOf(address, POOL);
      } catch {
        // keep the last known value
      }
    }),
  );
  index.holdingsAt = Date.now();
}

function tokenRow(address: string, acc: TokenAcc): TokenRow {
  const l = acc.launch;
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
  };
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
  const acc = index.tokens.get(key);
  if (!acc) return null;
  const trades = index.trades.filter((t) => t.token === key).map(tradeRow);
  return { token: tokenRow(key, acc), trades };
}
