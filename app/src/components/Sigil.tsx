"use client";
import { useState } from "react";
import { imageSrc } from "@/lib/images";

// Every token gets a seal derived from its address, so two launches never look alike
// even when nobody supplied an image.
const INKS = ["#15140f", "#2b3c94", "#6e2a22", "#3b4a26", "#4b3a63"];

export function Sigil({
  address,
  symbol,
  image = "",
  size = 40,
  preview,
}: {
  address: string;
  symbol: string;
  image?: string;
  size?: number;
  /** A local object URL, for the launch form before anything is uploaded. */
  preview?: string;
}) {
  const src = preview ?? imageSrc(image);
  // An image the proxy will not serve (gone from IPFS, blocked, not a token's) falls back to the seal.
  const [broken, setBroken] = useState<string | null>(null);
  if (src && broken !== src) {
    return (
      <span className="sigil photo" style={{ width: size, height: size }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt="" referrerPolicy="no-referrer" loading="lazy" onError={() => setBroken(src)} />
      </span>
    );
  }

  let seed = BigInt(address || "0x1");
  const take = (n: bigint) => {
    const v = seed % n;
    seed = seed / n || BigInt(address || "0x1") >> 7n;
    return Number(v);
  };
  const ink = INKS[take(BigInt(INKS.length))];
  const ticks = 10 + take(14n);
  const rotation = take(360n);
  const dash = 2 + take(6n);
  const letter = (symbol || "?").slice(0, 1).toUpperCase();

  // Rounded so the server and the browser agree on the last digit.
  const at = (v: number) => Math.round(v * 100) / 100;
  const marks = Array.from({ length: ticks }, (_, i) => {
    const angle = (i / ticks) * Math.PI * 2;
    const length = 3 + take(7n);
    const r1 = 28;
    const r2 = r1 - length;
    return (
      <line
        key={i}
        x1={at(32 + Math.cos(angle) * r1)}
        y1={at(32 + Math.sin(angle) * r1)}
        x2={at(32 + Math.cos(angle) * r2)}
        y2={at(32 + Math.sin(angle) * r2)}
        stroke={ink}
        strokeWidth={i % 3 === 0 ? 2 : 1.1}
        strokeLinecap="round"
      />
    );
  });

  return (
    <span className="sigil" style={{ width: size, height: size }}>
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <g transform={`rotate(${rotation} 32 32)`}>
          <circle cx="32" cy="32" r="30.5" fill="none" stroke={ink} strokeWidth="1.4" />
          <circle cx="32" cy="32" r="17" fill="none" stroke={ink} strokeWidth="1" strokeDasharray={`${dash} ${dash + 1}`} />
          {marks}
        </g>
        <text
          x="32"
          y="32"
          textAnchor="middle"
          dominantBaseline="central"
          fill={ink}
          style={{ fontFamily: "var(--serif)", fontStyle: "italic", fontSize: 22 }}
        >
          {letter}
        </text>
      </svg>
    </span>
  );
}
