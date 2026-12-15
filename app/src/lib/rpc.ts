import { hash, RpcProvider } from "starknet";
import { LAUNCHPAD, MIGRATOR, RPC_URLS, TOKEN_CLASS, TOTAL_SUPPLY } from "./config";
import { encodeByteArray, normalize, u256 } from "./felt";

const providers = RPC_URLS.map((nodeUrl) => new RpcProvider({ nodeUrl }));

export function provider(): RpcProvider {
  return providers[0];
}

/** Every configured endpoint, preferred first. */
export function allProviders(): readonly RpcProvider[] {
  return providers;
}

/** Tries each endpoint in turn; public RPCs drop requests now and then. */
export async function withProvider<T>(fn: (p: RpcProvider) => Promise<T>): Promise<T> {
  let last: unknown;
  for (const p of providers) {
    try {
      return await fn(p);
    } catch (err) {
      last = err;
    }
  }
  throw last;
}

export function call(contractAddress: string, entrypoint: string, calldata: string[] = []) {
  return withProvider((p) => p.callContract({ contractAddress, entrypoint, calldata }, "latest"));
}

export type OnChainCurve = {
  phase: number;
  creator: string;
  launchedAt: number;
  virtualQuote: bigint;
  virtualTokens: bigint;
  realQuote: bigint;
  tokensLeft: bigint;
};

export async function readCurve(token: string): Promise<OnChainCurve> {
  const r = await call(LAUNCHPAD, "curve", [token]);
  return {
    phase: Number(r[0]),
    creator: normalize(r[1]),
    launchedAt: Number(r[2]),
    virtualQuote: BigInt(r[3]),
    virtualTokens: BigInt(r[4]),
    realQuote: BigInt(r[5]),
    tokensLeft: BigInt(r[6]),
  };
}

export type OnChainConfig = {
  pool: string;
  quoteToken: string;
  tokenClass: string;
  feeBps: bigint;
  initialVirtualQuote: bigint;
  migrator: string;
  fees: bigint;
  snipeWindow: number;
  snipeStartBps: bigint;
};

export async function readConfig(): Promise<OnChainConfig> {
  const r = await call(LAUNCHPAD, "config");
  return {
    pool: normalize(r[0]),
    quoteToken: normalize(r[1]),
    tokenClass: normalize(r[2]),
    feeBps: BigInt(r[3]),
    initialVirtualQuote: BigInt(r[4]),
    migrator: normalize(r[5]),
    fees: BigInt(r[6]),
    snipeWindow: Number(r[7] ?? 0),
    snipeStartBps: BigInt(r[8] ?? 0),
  };
}

/** Quote waiting for this token's creator, and how many private claims they have made. */
export async function readCreatorFees(token: string): Promise<{ owed: bigint; claims: number }> {
  const [owed, claims] = await Promise.all([call(LAUNCHPAD, "creator_fees", [token]), call(LAUNCHPAD, "creator_claims", [token])]);
  return { owed: BigInt(owed[0]), claims: Number(claims[0]) };
}

/** What a trade on this curve pays right now, opening tax included. */
export async function readFeeBps(token: string): Promise<bigint> {
  const r = await call(LAUNCHPAD, "current_fee_bps", [token]);
  return BigInt(r[0]);
}

/** The locked Ekubo position a graduated token's liquidity sits in. */
export async function readGraduation(token: string): Promise<{ positionId: number; liquidity: bigint }> {
  const r = await call(MIGRATOR, "graduation", [token]);
  return { positionId: Number(r[0]), liquidity: BigInt(r[1]) };
}

export async function balanceOf(token: string, owner: string): Promise<bigint> {
  const r = await call(token, "balance_of", [owner]);
  return BigInt(r[0]) + (BigInt(r[1] ?? 0) << 128n);
}

/**
 * Where `launch` will deploy this token. Worked out locally, the same way the launchpad's
 * `token_address` view does, so a private launch never opens its note on an address an
 * RPC handed back late or wrong.
 */
export function predictTokenAddress(name: string, symbol: string, salt: string): string {
  const calldata = [...encodeByteArray(name), ...encodeByteArray(symbol), ...u256(TOTAL_SUPPLY), LAUNCHPAD];
  return normalize(hash.calculateContractAddressFromHash(salt, TOKEN_CLASS, calldata, LAUNCHPAD));
}

export async function blockNumber(): Promise<number> {
  return withProvider((p) => p.getBlockNumber());
}
