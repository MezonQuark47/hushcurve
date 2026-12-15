import deployment from "./deployment.json";

// Everything that differs between deployments comes from deployment.json. A field the
// file does not carry falls back to what the Sepolia v3 launchpad uses, so an older
// record keeps working unchanged.
type Deployment = typeof deployment &
  Partial<{
    network: string;
    pool: string;
    quoteToken: string;
    quoteSymbol: string;
    quoteName: string;
    quoteDecimals: number;
    curveSupply: string;
    ekuboCore: string;
    ekuboRouter: string;
  }>;
const d = deployment as Deployment;

const MAINNET = d.network === "mainnet";

export const CHAIN_ID = MAINNET ? "0x534e5f4d41494e" : "0x534e5f5345504f4c4941";
export const NETWORK_LABEL = MAINNET ? "Mainnet" : "Sepolia";

export const RPC_URLS = [
  process.env.NEXT_PUBLIC_RPC_URL,
  ...(MAINNET
    ? ["https://starknet-rpc.publicnode.com"]
    : ["https://starknet-sepolia-rpc.publicnode.com", "https://api.zan.top/public/starknet-sepolia/rpc/v0_10"]),
].filter((u): u is string => Boolean(u));

export const LAUNCHPAD = d.launchpad;
export const MIGRATOR = d.migrator;
export const TOKEN_CLASS = d.tokenClass;
export const SWAP_HELPER = d.swapHelper;
export const LAUNCHPAD_FROM_BLOCK = d.fromBlock;
export const IS_DEPLOYED = BigInt(d.launchpad) !== 0n;

export const POOL = d.pool ?? "0x0254a6b2997ef52e9f830ce1f543f6b29768295e8d17e2267d672c552cfe0d91";
// Ekubo on Sepolia, from ekubo.org/docs/reference/contracts/starknet-sepolia.
export const EKUBO_CORE = d.ekuboCore ?? "0x0444a09d96389aa7148f1aada508e30b71299ffe650d9c97fdaae38cb9a23384";
export const EKUBO_ROUTER = d.ekuboRouter ?? "0x0045f933adf0607292468ad1c1dedaa74d5ad166392590e72676a34d01d7b763";
export const EXPLORER = MAINNET ? "https://voyager.online" : "https://sepolia.voyager.online";

/** STRK itself: gas, and the relayer's fee for private orders, whatever the curves are priced in. */
export const STRK = "0x04718f5a0fc34cc1af16a1cdee98ffb20c31f5cd61d6ab07201858f4287c938d";

/** What the curves are priced in: STRK on Sepolia, USDC planned for mainnet. */
export const QUOTE = d.quoteToken ?? STRK;
export const QUOTE_SYMBOL = d.quoteSymbol ?? "STRK";
export const QUOTE_DECIMALS = d.quoteDecimals ?? 18;
export const QUOTE_IS_STRK = BigInt(QUOTE) === BigInt(STRK);

export type Asset = { address: string; symbol: string; name: string; decimals: number };
const STRK_ASSET: Asset = { address: STRK, symbol: "STRK", name: "Starknet Token", decimals: 18 };
/** What a private trader keeps shielded: the quote, and STRK for Ready's relayer when the quote is something else. */
export const BASE_ASSETS: Asset[] = QUOTE_IS_STRK
  ? [STRK_ASSET]
  : [{ address: QUOTE, symbol: QUOTE_SYMBOL, name: d.quoteName ?? QUOTE_SYMBOL, decimals: QUOTE_DECIMALS }, STRK_ASSET];
export const SHIELDED_TOKENS = BASE_ASSETS.map((a) => a.address);

/** Launch tokens and STRK both have 18 decimals. */
export const DECIMALS = 18;
export const ONE = 10n ** 18n;
export const TOTAL_SUPPLY = 10n ** 27n;
// 800M on the curve on the v3 launchpad; pump.fun's 793.1M from v4 on, where the pool
// then opens at the curve's last price with every unit the curve raised.
export const CURVE_SUPPLY = BigInt(d.curveSupply ?? "800000000000000000000000000");
export const LP_RESERVE = TOTAL_SUPPLY - CURVE_SUPPLY;
export const VIRTUAL_TOKENS = 1073n * 10n ** 24n;
export const BPS = 10_000n;
/** The creator's share of the trading fee, fixed in the launchpad (as on Pons). */
export const CREATOR_SHARE_BPS = 7000n;
/** The creator's buy in the launch transaction stops at 5% of supply. */
export const MAX_DEV_BUY = 5n * 10n ** 25n;
/** While the opening tax runs, one order stops at 5.5% of supply. */
export const MAX_EARLY_BUY = 55n * 10n ** 24n;

/** What Ready's relayer took from the shielded STRK balance on every private order so far. */
export const RELAYER_FEE = 2n * ONE;
