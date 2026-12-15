import { isTokenImage } from "@/lib/indexer";
import { cidOf, sniffImage } from "@/lib/images";

export const dynamic = "force-dynamic";

// Fixed list: the server never fetches a host a token creator chose. dweb.link answers
// path requests with a redirect to its subdomain form, which is followed only there.
const GATEWAYS = ["https://ipfs.io/ipfs/", "https://gateway.pinata.cloud/ipfs/", "https://dweb.link/ipfs/"];
const REDIRECT_HOSTS = /^[a-z0-9]+\.ipfs\.dweb\.link$/;
const MAX_BYTES = 2_000_000;
const CACHE_BYTES = 64_000_000;

// Operator kill switch for images that must not be served, whatever token uses them.
const BLOCKED = new Set((process.env.BLOCKED_IMAGE_CIDS ?? "").split(",").map((s) => s.trim()).filter(Boolean));

type Hit = { body: Uint8Array; type: string };
const cache = new Map<string, Hit>();
let cachedBytes = 0;
const inflight = new Map<string, Promise<Hit | null>>();

function remember(cid: string, hit: Hit) {
  cache.set(cid, hit);
  cachedBytes += hit.body.length;
  for (const [key, old] of cache) {
    if (cachedBytes <= CACHE_BYTES) break;
    cache.delete(key);
    cachedBytes -= old.body.length;
  }
}

async function fetchCapped(url: string, hops = 1): Promise<Uint8Array | null> {
  const res = await fetch(url, { signal: AbortSignal.timeout(8000), redirect: "manual" });
  if (res.status >= 300 && res.status < 400) {
    const next = new URL(res.headers.get("location") ?? "", url);
    if (hops === 0 || next.protocol !== "https:" || !REDIRECT_HOSTS.test(next.hostname)) return null;
    return fetchCapped(next.toString(), hops - 1);
  }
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

async function load(cid: string): Promise<Hit | null> {
  for (const gateway of GATEWAYS) {
    try {
      const body = await fetchCapped(gateway + cid);
      const type = body && sniffImage(body);
      if (body && type) return { body, type };
    } catch {
      // try the next gateway
    }
  }
  return null;
}

const notFound = () =>
  new Response("Image unavailable", { status: 404, headers: { "cache-control": "no-store" } });

export async function GET(_req: Request, ctx: { params: Promise<{ cid: string }> }) {
  const { cid: raw } = await ctx.params;
  const cid = cidOf(`ipfs://${raw}`);
  if (!cid) return new Response("Not an IPFS CID", { status: 400 });
  // Not an open IPFS proxy: only images of tokens on this launchpad, so nobody can host
  // arbitrary files under this domain or make the server fetch whatever they like.
  if (BLOCKED.has(cid)) return notFound();
  if (!cache.has(cid) && !(await isTokenImage(cid).catch(() => false))) return notFound();

  let hit = cache.get(cid) ?? null;
  if (!hit) {
    let pending = inflight.get(cid);
    if (!pending) {
      pending = load(cid).finally(() => inflight.delete(cid));
      inflight.set(cid, pending);
    }
    hit = await pending;
    if (hit) remember(cid, hit);
  }
  if (!hit) return notFound();

  return new Response(hit.body as BodyInit, {
    headers: {
      "content-type": hit.type,
      // Content-addressed, so it can never change under the same URL.
      "cache-control": "public, max-age=31536000, immutable",
      "content-security-policy": "default-src 'none'",
      "x-content-type-options": "nosniff",
      "cross-origin-resource-policy": "same-origin",
    },
  });
}
