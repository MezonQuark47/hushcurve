// Token images are IPFS only and always reach the browser through /api/img, so the
// person who launched a token never sees who looked at it.

const CID = /^(Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{50,100})$/;

export const MAX_IMAGE_BYTES = 1_000_000;

export function cidOf(image: string): string | null {
  if (!image.startsWith("ipfs://")) return null;
  const cid = image.slice("ipfs://".length).replace(/^ipfs\//, "");
  return CID.test(cid) ? cid : null;
}

export function imageSrc(image: string): string | null {
  const cid = cidOf(image);
  return cid ? `/api/img/${cid}` : null;
}

/** Identifies the format from the first bytes rather than trusting a content type. */
export function sniffImage(bytes: Uint8Array): "image/png" | "image/jpeg" | "image/gif" | "image/webp" | null {
  const b = bytes;
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length > 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return "image/gif";
  if (
    b.length > 12 &&
    b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
    b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}
