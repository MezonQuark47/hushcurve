import { cidOf, sniffImage } from "@/lib/images";

export const dynamic = "force-dynamic";

// Fixed list: the server never fetches a host a token creator chose.
const GATEWAYS = ["https://ipfs.io/ipfs/", "https://dweb.link/ipfs/", "https://gateway.pinata.cloud/ipfs/"];
const MAX_BYTES = 2_000_000;

const cache = new Map<string, { body: Uint8Array; type: string }>();

async function fetchCapped(url: string): Promise<Uint8Array | null> {
  const res = await fetch(url, { signal: AbortSignal.timeout(8000), redirect: "error" });
  if (!res.ok || !res.body) return null;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

export async function GET(_req: Request, ctx: { params: Promise<{ cid: string }> }) {
  const { cid: raw } = await ctx.params;
  const cid = cidOf(`ipfs://${raw}`);
  if (!cid) return new Response("Not an IPFS CID", { status: 400 });

  let hit = cache.get(cid);
  if (!hit) {
    for (const gateway of GATEWAYS) {
      try {
        const body = await fetchCapped(gateway + cid);
        const type = body && sniffImage(body);
        if (body && type) {
          hit = { body, type };
          if (cache.size > 500) cache.delete(cache.keys().next().value as string);
          cache.set(cid, hit);
          break;
        }
      } catch {
        // try the next gateway
      }
    }
  }
  if (!hit) return new Response("Image unavailable", { status: 404 });

  return new Response(hit.body as BodyInit, {
    headers: {
      "content-type": hit.type,
      // Content-addressed, so it can never change under the same URL.
      "cache-control": "public, max-age=31536000, immutable",
      "content-security-policy": "default-src 'none'",
      "x-content-type-options": "nosniff",
    },
  });
}
