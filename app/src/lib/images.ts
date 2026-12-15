// Token images are IPFS only and always reach the browser through /api/img, so the
// person who launched a token never sees who looked at it.

const CID = /^(Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{50,100})$/;

export const MAX_IMAGE_BYTES = 1_000_000;

export type ImageType = "image/png" | "image/jpeg" | "image/gif" | "image/webp";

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
export function sniffImage(bytes: Uint8Array): ImageType | null {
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

/**
 * Keeps the pixels and drops everything a camera or an editor writes about the file:
 * EXIF (GPS position, camera serial, time taken), XMP, comments, text chunks, embedded
 * thumbnails and anything after the end of the image. A pinned file is public for good,
 * and one GPS tag would undo a withheld launch. Throws when the file does not parse.
 */
export function stripMetadata(bytes: Uint8Array, type: ImageType): Uint8Array {
  switch (type) {
    case "image/jpeg":
      return stripJpeg(bytes);
    case "image/png":
      return stripPng(bytes);
    case "image/webp":
      return stripWebp(bytes);
    case "image/gif":
      return stripGif(bytes);
  }
}

class BadImage extends Error {}

function need(ok: boolean, what: string): asserts ok {
  if (!ok) throw new BadImage(what);
}

function ascii(b: Uint8Array, at: number, length: number): string {
  return String.fromCharCode(...b.subarray(at, at + length));
}

function join(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

function stripJpeg(b: Uint8Array): Uint8Array {
  const out: Uint8Array[] = [b.subarray(0, 2)];
  let i = 2;
  for (;;) {
    need(i + 1 < b.length && b[i] === 0xff, "JPEG marker expected");
    while (b[i + 1] === 0xff) {
      i++;
      need(i + 1 < b.length, "JPEG ends early");
    }
    const marker = b[i + 1];
    if (marker === 0xd9) {
      out.push(Uint8Array.of(0xff, 0xd9));
      return join(out);
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      out.push(b.subarray(i, i + 2));
      i += 2;
      continue;
    }
    need(i + 3 < b.length, "JPEG ends early");
    const length = (b[i + 2] << 8) | b[i + 3];
    const end = i + 2 + length;
    need(length >= 2 && end <= b.length, "JPEG segment runs past the end");
    if (keepJpegSegment(marker, b.subarray(i + 4, end))) out.push(b.subarray(i, end));
    i = end;

    if (marker === 0xda) {
      // Entropy-coded data runs until a marker that is neither a stuffed 0xFF nor a restart.
      let j = i;
      while (j + 1 < b.length && !(b[j] === 0xff && b[j + 1] !== 0x00 && !(b[j + 1] >= 0xd0 && b[j + 1] <= 0xd7))) j++;
      need(j + 1 < b.length, "JPEG scan never ends");
      out.push(b.subarray(i, j));
      i = j;
    }
  }
}

function keepJpegSegment(marker: number, body: Uint8Array): boolean {
  if (marker === 0xfe) return false; // comment
  // JFIF only; a JFXX extension carries a thumbnail, which can show what a crop removed.
  if (marker === 0xe0) return ascii(body, 0, 5) === "JFIF\0";
  if (marker === 0xee) return true; // Adobe colour transform, needed to decode CMYK
  if (marker === 0xe2) return ascii(body, 0, 12) === "ICC_PROFILE\0";
  if (marker >= 0xe1 && marker <= 0xef) return false; // EXIF, XMP, MPF, IPTC, maker notes
  return true;
}

// Everything needed to draw the image; text, EXIF, timestamps and private chunks go.
const PNG_KEEP = new Set([
  "IHDR", "PLTE", "IDAT", "IEND", "tRNS", "cHRM", "gAMA", "iCCP", "sBIT", "sRGB", "cICP", "mDCv", "cLLi",
  "bKGD", "hIST", "pHYs", "acTL", "fcTL", "fdAT",
]);

function stripPng(b: Uint8Array): Uint8Array {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out: Uint8Array[] = [b.subarray(0, 8)];
  let i = 8;
  for (;;) {
    need(i + 12 <= b.length, "PNG ends early");
    const length = view.getUint32(i);
    const type = ascii(b, i + 4, 4);
    const end = i + 12 + length;
    need(end <= b.length, "PNG chunk runs past the end");
    if (PNG_KEEP.has(type)) out.push(b.subarray(i, end));
    i = end;
    if (type === "IEND") return join(out);
  }
}

const WEBP_KEEP = new Set(["VP8 ", "VP8L", "VP8X", "ALPH", "ANIM", "ANMF", "ICCP"]);

function stripWebp(b: Uint8Array): Uint8Array {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const riffEnd = Math.min(b.length, 8 + view.getUint32(4, true));
  const chunks: Uint8Array[] = [];
  let i = 12;
  while (i + 8 <= riffEnd) {
    const id = ascii(b, i, 4);
    const size = view.getUint32(i + 4, true);
    need(i + 8 + size <= riffEnd, "WebP chunk runs past the end");
    const end = Math.min(riffEnd, i + 8 + size + (size & 1));
    if (id === "VP8X") {
      need(size >= 10, "WebP VP8X chunk too short");
      const chunk = b.slice(i, end);
      chunk[8] &= ~0x0c; // the EXIF and XMP flags, since those chunks are gone
      chunks.push(chunk);
    } else if (WEBP_KEEP.has(id)) {
      chunks.push(b.subarray(i, end));
    }
    i = end;
  }
  need(chunks.length > 0, "WebP has no image data");
  const body = join(chunks);
  const header = new Uint8Array(12);
  header.set(b.subarray(0, 4));
  new DataView(header.buffer).setUint32(4, 4 + body.length, true);
  header.set(b.subarray(8, 12), 8);
  return join([header, body]);
}

function skipSubBlocks(b: Uint8Array, at: number): number {
  let j = at;
  for (;;) {
    need(j < b.length, "GIF ends early");
    const n = b[j];
    j += 1 + n;
    if (n === 0) return j;
  }
}

function stripGif(b: Uint8Array): Uint8Array {
  const signature = ascii(b, 0, 6);
  need((signature === "GIF87a" || signature === "GIF89a") && b.length >= 13, "Not a GIF");
  let i = 13;
  if (b[10] & 0x80) i += 3 * (1 << ((b[10] & 7) + 1));
  need(i <= b.length, "GIF ends early");
  const out: Uint8Array[] = [b.subarray(0, i)];
  for (;;) {
    need(i < b.length, "GIF ends early");
    const block = b[i];
    if (block === 0x3b) {
      out.push(Uint8Array.of(0x3b));
      return join(out);
    }
    if (block === 0x2c) {
      need(i + 10 <= b.length, "GIF ends early");
      let j = i + 10;
      if (b[i + 9] & 0x80) j += 3 * (1 << ((b[i + 9] & 7) + 1));
      j = skipSubBlocks(b, j + 1);
      out.push(b.subarray(i, j));
      i = j;
      continue;
    }
    need(block === 0x21 && i + 1 < b.length, "GIF block not recognised");
    const label = b[i + 1];
    const j = skipSubBlocks(b, i + 2);
    // Frame timing and the looping extension stay; comments, XMP and the rest go.
    const looping =
      label === 0xff && b[i + 2] === 11 && ["NETSCAPE2.0", "ANIMEXTS1.0"].includes(ascii(b, i + 3, 11));
    if (label === 0xf9 || looping) out.push(b.subarray(i, j));
    i = j;
  }
}
