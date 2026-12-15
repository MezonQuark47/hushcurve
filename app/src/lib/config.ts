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
export const LAUNCHPAD_FROM_BLOCK = deployment.fromBlock;
export const IS_DEPLOYED = BigInt(deployment.launchpad) !== 0n;

export const POOL = "0x0254a6b2997ef52e9f830ce1f543f6b29768295e8d17e2267d672c552cfe0d91";
export const STRK = "0x04718f5a0fc34cc1af16a1cdee98ffb20c31f5cd61d6ab07201858f4287c938d";
export const EXPLORER = "https://sepolia.voyager.online";

export const DECIMALS = 18;
export const ONE = 10n ** 18n;
export const TOTAL_SUPPLY = 10n ** 27n;
export const CURVE_SUPPLY = 8n * 10n ** 26n;
export const LP_RESERVE = 2n * 10n ** 26n;
export const VIRTUAL_TOKENS = 1073n * 10n ** 24n;
export const BPS = 10_000n;
