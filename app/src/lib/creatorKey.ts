// The key behind a private creator's fees. The launchpad only knows the hash of the next
// key; each claim reveals one key and commits to the one after it, so a key that has
// appeared on-chain is already worthless. Every key comes from one seed that never
// leaves this browser unless its owner downloads it.
import { hash } from "starknet";
import { hex } from "./felt";

const PREFIX = "hushcurve.creator.";

export function newSeed(): string {
  const bytes = new Uint8Array(31);
  crypto.getRandomValues(bytes);
  return hex(bytes.reduce((v, b) => (v << 8n) | BigInt(b), 0n));
}

/** The key for claim number `k` (counting from zero). */
export function keyAt(seed: string, k: number): string {
  return hash.computePoseidonHashOnElements([seed, hex(k)]);
}

/** What the launchpad stores before claim number `k`: the hash of that claim's key. */
export function commitAt(seed: string, k: number): string {
  return hash.computePoseidonHashOnElements([keyAt(seed, k)]);
}

const slot = (token: string) => PREFIX + BigInt(token).toString(16);

export function storedSeed(token: string): string | null {
  try {
    return localStorage.getItem(slot(token));
  } catch {
    return null;
  }
}

export function storeSeed(token: string, seed: string): boolean {
  try {
    localStorage.setItem(slot(token), seed);
    return true;
  } catch {
    return false;
  }
}

/** The file a creator keeps. Losing it, and this browser's copy, loses the fees for good. */
export function downloadSeed(token: string, symbol: string, seed: string) {
  const body = JSON.stringify({ hushcurve: "creator-key", token, symbol, seed }, null, 2);
  const url = URL.createObjectURL(new Blob([body], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `hushcurve-creator-key-${symbol || "token"}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Reads a downloaded key file; null when it is not one, or is for another token. */
export async function readSeedFile(file: File, token: string): Promise<string | null> {
  try {
    const data = JSON.parse(await file.text()) as { hushcurve?: string; token?: string; seed?: string };
    if (data.hushcurve !== "creator-key" || !data.seed || !data.token) return null;
    if (BigInt(data.token) !== BigInt(token)) return null;
    return hex(BigInt(data.seed));
  } catch {
    return null;
  }
}
