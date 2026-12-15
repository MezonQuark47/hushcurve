import deployment from "./deployment.json";

export const CHAIN_ID = "0x534e5f5345504f4c4941";
export const NETWORK_LABEL = "Sepolia";

export const RPC_URLS = [
  process.env.NEXT_PUBLIC_RPC_URL,
  "https://starknet-sepolia-rpc.publicnode.com",
  "https://api.zan.top/public/starknet-sepolia/rpc/v0_10",
].filter((u): u is string => Boolean(u));

export const LAUNCHPAD = deployment.launchpad;
export const MIGRATOR = deployment.migrator;
export const TOKEN_CLASS = deployment.tokenClass;
export const SWAP_HELPER = deployment.swapHelper;
export const LAUNCHPAD_FROM_BLOCK = deployment.fromBlock;
export const IS_DEPLOYED = BigInt(deployment.launchpad) !== 0n;

export const POOL = "0x0254a6b2997ef52e9f830ce1f543f6b29768295e8d17e2267d672c552cfe0d91";
// Ekubo on Sepolia, from ekubo.org/docs/reference/contracts/starknet-sepolia.
export const EKUBO_CORE = "0x0444a09d96389aa7148f1aada508e30b71299ffe650d9c97fdaae38cb9a23384";
export const EKUBO_ROUTER = "0x0045f933adf0607292468ad1c1dedaa74d5ad166392590e72676a34d01d7b763";
export const STRK = "0x04718f5a0fc34cc1af16a1cdee98ffb20c31f5cd61d6ab07201858f4287c938d";
export const EXPLORER = "https://sepolia.voyager.online";

export const DECIMALS = 18;
export const ONE = 10n ** 18n;
export const TOTAL_SUPPLY = 10n ** 27n;
export const CURVE_SUPPLY = 8n * 10n ** 26n;
export const LP_RESERVE = 2n * 10n ** 26n;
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
