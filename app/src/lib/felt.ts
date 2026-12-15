const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
const WORD_LIMIT = 1n << 248n;

export const hex = (v: bigint | number | string) => "0x" + BigInt(v).toString(16);

export function normalize(address: string): string {
  return "0x" + BigInt(address).toString(16).padStart(64, "0");
}

export function sameAddress(a?: string, b?: string): boolean {
  if (!a || !b) return false;
  try {
    return BigInt(a) === BigInt(b);
  } catch {
    return false;
  }
}

/** Cairo `ByteArray` serde: [full_word_count, ...31-byte words, pending_word, pending_len]. */
export function encodeByteArray(value: string): string[] {
  const bytes = encoder.encode(value);
  const words: string[] = [];
  let i = 0;
  for (; i + 31 <= bytes.length; i += 31) words.push(bytesToFelt(bytes.subarray(i, i + 31)));
  const pending = bytes.subarray(i);
  return [hex(words.length), ...words, bytesToFelt(pending), hex(pending.length)];
}

/**
 * Strict: throws unless the value is in canonical form. Cairo's serde does not check
 * that the pending word fits its declared length, and a value that breaks that rule
 * reads differently here than in a wallet or an explorer.
 */
export function decodeByteArray(felts: string[], at: number): { value: string; next: number } {
  const word = (i: number) => {
    if (i >= felts.length) throw new Error("ByteArray runs past the end of the data");
    return BigInt(felts[i]);
  };
  const count = Number(word(at));
  if (count > 64) throw new Error("ByteArray is implausibly long");
  const parts: Uint8Array[] = [];
  for (let k = 0; k < count; k++) {
    const w = word(at + 1 + k);
    if (w >= WORD_LIMIT) throw new Error("ByteArray word is wider than 31 bytes");
    parts.push(feltToBytes(felts[at + 1 + k], 31));
  }
  const pending = word(at + 1 + count);
  const pendingLen = Number(word(at + 2 + count));
  if (pendingLen > 30 || pending >= 1n << BigInt(8 * pendingLen)) {
    throw new Error("ByteArray pending word does not match its length");
  }
  if (pendingLen > 0) parts.push(feltToBytes(felts[at + 1 + count], pendingLen));
  const joined = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    joined.set(p, o);
    o += p.length;
  }
  return { value: decoder.decode(joined), next: at + 3 + count };
}

function bytesToFelt(bytes: Uint8Array): string {
  let v = 0n;
  for (const b of bytes) v = (v << 8n) | BigInt(b);
  return hex(v);
}

function feltToBytes(felt: string, length: number): Uint8Array {
  let v = BigInt(felt);
  const out = new Uint8Array(length);
  for (let k = length - 1; k >= 0; k--) {
    out[k] = Number(v & 0xffn);
    v >>= 8n;
  }
  return out;
}

export function u256(value: bigint): [string, string] {
  const mask = (1n << 128n) - 1n;
  return [hex(value & mask), hex(value >> 128n)];
}

export function randomSalt(): string {
  const bytes = new Uint8Array(30);
  crypto.getRandomValues(bytes);
  return bytesToFelt(bytes);
}
