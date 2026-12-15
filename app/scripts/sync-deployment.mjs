// Copies contracts/deployments/<network>.json into the app, adding the block the
// launchpad was deployed in so the indexer knows where to start reading.
//   npm run sync-deployment              (sepolia)
//   npm run sync-deployment -- mainnet
import { readFile, writeFile } from "node:fs/promises";
import { RpcProvider } from "starknet";

const network = process.argv[2] ?? "sepolia";
const RPC = {
  sepolia: "https://starknet-sepolia-rpc.publicnode.com",
  mainnet: "https://starknet-rpc.publicnode.com",
};
if (!RPC[network]) throw new Error(`Unknown network "${network}"; use sepolia or mainnet.`);

const source = new URL(`../../contracts/deployments/${network}.json`, import.meta.url);
const target = new URL("../src/lib/deployment.json", import.meta.url);

const d = JSON.parse(await readFile(source, "utf8"));
const rpc = new RpcProvider({ nodeUrl: process.env.RPC ?? RPC[network] });
const receipt = await rpc.waitForTransaction(d.deployTx, { retryInterval: 3000 });
const fromBlock = Number(receipt.value.block_number ?? 0);

const out = {
  network: d.network,
  launchpad: d.launchpad,
  migrator: d.migrator ?? "0x0",
  swapHelper: d.swapHelper ?? "0x0",
  previousMigrator: d.previousMigrator ?? "0x0",
  fromBlock,
  tokenClass: d.tokenClass,
  launchpadClass: d.launchpadClass,
  owner: d.owner,
};
// Records from the v4 deploy script on also carry the quote token and the curve split;
// the app falls back to the Sepolia v3 values for anything missing.
for (const key of ["pool", "quoteToken", "quoteSymbol", "quoteName", "quoteDecimals", "curveSupply", "ekuboCore", "ekuboRouter"]) {
  if (d[key] !== undefined) out[key] = d[key];
}
await writeFile(target, JSON.stringify(out, null, 2) + "\n");
console.log(out);
