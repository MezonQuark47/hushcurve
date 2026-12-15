// Copies contracts/deployments/sepolia.json into the app, adding the block the
// launchpad was deployed in so the indexer knows where to start reading.
import { readFile, writeFile } from "node:fs/promises";
import { RpcProvider } from "starknet";

const source = new URL("../../contracts/deployments/sepolia.json", import.meta.url);
const target = new URL("../src/lib/deployment.json", import.meta.url);

const d = JSON.parse(await readFile(source, "utf8"));
const rpc = new RpcProvider({ nodeUrl: "https://starknet-sepolia-rpc.publicnode.com" });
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
await writeFile(target, JSON.stringify(out, null, 2) + "\n");
console.log(out);
