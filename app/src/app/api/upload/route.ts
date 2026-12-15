import { MAX_IMAGE_BYTES, sniffImage } from "@/lib/images";

export const dynamic = "force-dynamic";

const WINDOW_MS = 10 * 60 * 1000;
const PER_WINDOW = 6;
const recent = new Map<string, number[]>();

function allowed(ip: string): boolean {
  const now = Date.now();
  const hits = (recent.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  if (hits.length >= PER_WINDOW) return false;
  hits.push(now);
  recent.set(ip, hits);
  return true;
}

/** Pins a token image to IPFS and answers with its ipfs:// URI. */
export async function POST(req: Request) {
  const jwt = process.env.PINATA_JWT;
  if (!jwt) return Response.json({ error: "Image uploads are not set up on this deployment." }, { status: 503 });

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!allowed(ip)) return Response.json({ error: "Too many uploads. Try again in a few minutes." }, { status: 429 });

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return Response.json({ error: "No file." }, { status: 400 });
  if (file.size > MAX_IMAGE_BYTES) return Response.json({ error: "Images stop at 1 MB." }, { status: 413 });

  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniffImage(bytes);
  if (!type) return Response.json({ error: "PNG, JPEG, GIF or WebP only." }, { status: 415 });

  const body = new FormData();
  body.append("file", new Blob([bytes], { type }), "token-image");
  body.append("pinataMetadata", JSON.stringify({ name: "hushcurve-token-image" }));
  const res = await fetch("https://api.pinata.cloud/pinning/pinFileToIPFS", {
    method: "POST",
    headers: { authorization: `Bearer ${jwt}` },
    body,
    signal: AbortSignal.timeout(20000),
  }).catch(() => null);
  if (!res?.ok) return Response.json({ error: "Pinning failed. Try again." }, { status: 502 });

  const { IpfsHash } = (await res.json()) as { IpfsHash?: string };
  if (!IpfsHash) return Response.json({ error: "Pinning failed. Try again." }, { status: 502 });
  return Response.json({ uri: `ipfs://${IpfsHash}` });
}
