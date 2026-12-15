"use client";
import { useState } from "react";

/** Copies a value (usually a contract address) and says so for a moment. */
export function CopyButton({ value, label = "Copy", className = "" }: { value: string; label?: string; className?: string }) {
  const [copied, setCopied] = useState(false);

  async function copy(e: React.MouseEvent) {
    // Cards are links; copying must not open the token.
    e.preventDefault();
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      // Clipboard can be blocked; the address is still on screen to select by hand.
    }
  }

  return (
    <button type="button" className={`copy ${copied ? "copied" : ""} ${className}`} onClick={copy} aria-label={`${label}: ${value}`}>
      {copied ? "Copied" : label}
    </button>
  );
}
