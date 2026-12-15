import { cidOf, MAX_IMAGE_BYTES, sniffImage, stripMetadata } from "@/lib/images";

export const dynamic = "force-dynamic";

const WINDOW_MS = 10 * 60 * 1000;
const PER_IP = 6;
// Uploads pin to the operator's Pinata account, so one instance also stops at a total.
const PER_INSTANCE = 60;
const recent = new Map<string, number[]>();
let total: number[] = [];

function allowed(ip: string): boolean {
  const now = Date.now();
  total = total.filter((t) => now - t < WINDOW_MS);
  if (recent.size > 5000) {
    for (const [key, hits] of recent) if (hits.every((t) => now - t >= WINDOW_MS)) recent.delete(key);
  }
  const hits = (recent.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  if (hits.length >= PER_IP || total.length >= PER_INSTANCE) return false;
  hits.push(now);
  total.push(now);
  recent.set(ip, hits);
  return true;
}

/** Only the launch form on this site may upload; a page elsewhere cannot borrow it. */
function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

const fail = (error: string, status: number) => Response.json({ error }, { status });

/** Pins a token image to IPFS and answers with its ipfs:// URI. */
export async function POST(req: Request) {
  const jwt = process.env.PINATA_JWT;
  if (!jwt) return fail("Image uploads are not set up on this deployment.", 503);
  if (!sameOrigin(req)) return fail("Uploads only come from the launch form.", 403);

  // Refuse oversized bodies before reading them.
  const declared = Number(req.headers.get("content-length") ?? NaN);
  if (!Number.isFinite(declared)) return fail("Missing content length.", 411);
  if (declared > MAX_IMAGE_BYTES + 16_384) return fail("Images stop at 1 MB.", 413);

  const ip = req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  if (!allowed(ip)) return fail("Too many uploads. Try again in a few minutes.", 429);

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return fail("No file.", 400);
  if (file.size > MAX_IMAGE_BYTES) return fail("Images stop at 1 MB.", 413);

  const type = sniffImage(new Uint8Array(await file.slice(0, 16).arrayBuffer()));
  if (!type) return fail("PNG, JPEG, GIF or WebP only.", 415);
  let clean: Uint8Array;
  try {
    clean = stripMetadata(new Uint8Array(await file.arrayBuffer()), type);
  } catch {
    return fail("That image could not be read. Try exporting it again.", 415);
  }

  const body = new FormData();
  body.append("file", new Blob([clean as BlobPart], { type }), "token-image");
  body.append("pinataMetadata", JSON.stringify({ name: "hushcurve-token-image" }));
  try {
    const res = await fetch("https://api.pinata.cloud/pinning/pinFileToIPFS", {
      method: "POST",
      headers: { authorization: `Bearer ${jwt}` },
      body,
      signal: AbortSignal.timeout(20000),
    });
    const { IpfsHash } = (await res.json()) as { IpfsHash?: string };
    const uri = `ipfs://${IpfsHash}`;
    if (!res.ok || !IpfsHash || !cidOf(uri)) throw new Error("pinning failed");
    return Response.json({ uri });
  } catch {
    return fail("Pinning failed. Try again.", 502);
  }
}
