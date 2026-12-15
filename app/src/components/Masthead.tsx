"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { NETWORK_LABEL } from "@/lib/config";
import { onWrongNetwork, useWallet } from "@/state/wallet";
import { useFeedContext } from "./FeedProvider";
import { WalletButton } from "./WalletButton";

const LINKS = [
  { href: "/", label: "The floor" },
  { href: "/launch", label: "File a launch" },
  { href: "/vault", label: "Vault" },
  { href: "/stats", label: "Stats" },
  { href: "/method", label: "Method" },
];

export function Masthead() {
  const path = usePathname();
  const { feed } = useFeedContext();
  const { chainId, wallet, switching, switchToSepolia, error } = useWallet();
  const today = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const xverse = wallet ? /xverse/i.test(wallet.name) : false;

  return (
    <header className="mast">
      {onWrongNetwork(chainId) && (
        <div className="banner">
          {xverse ? (
            <>Xverse is on mainnet. Set Settings → Network → Testnet in the wallet, then reload this page.</>
          ) : (
            <>
              Your wallet is on mainnet. Hushcurve runs on Starknet {NETWORK_LABEL}.{" "}
              <button className="banner-btn" onClick={switchToSepolia} disabled={switching}>
                {switching ? "Check your wallet…" : `Switch to ${NETWORK_LABEL}`}
              </button>
              {error && <span className="banner-note">{error}</span>}
            </>
          )}
        </div>
      )}
      <div className="page">
        <div className="mast-row">
          <Link href="/" className="wordmark" aria-label="Hushcurve home">
            <em>Hush</em>curve
            <svg viewBox="40 60 432 400" aria-hidden="true">
              <path d="M88 408 C224 406 334 356 424 104" fill="none" stroke="currentColor" strokeWidth="38" strokeLinecap="round" />
              <circle cx="424" cy="104" r="28" fill="currentColor" />
              <path
                transform="translate(290 336) rotate(-42.9)"
                fill="currentColor"
                stroke="var(--paper)"
                strokeWidth="18"
                paintOrder="stroke"
                d="M-90 -37 L-30 -39 L30 -37 L90 -39 L88 0 L90 39 L30 37 L-30 39 L-90 37 L-88 0 Z"
              />
            </svg>
          </Link>
          <nav className="nav">
            {LINKS.map((l) => (
              <Link key={l.href} href={l.href} aria-current={isActive(path, l.href) ? "page" : undefined}>
                {l.label}
              </Link>
            ))}
            <WalletButton />
          </nav>
        </div>
        <div className="dateline">
          <span>{today}</span>
          <span>Starknet {NETWORK_LABEL} edition</span>
          <span className="live">{feed?.latestBlock ? `Block ${feed.latestBlock.toLocaleString("en-US")}` : "Connecting"}</span>
        </div>
      </div>
    </header>
  );
}

function isActive(path: string, href: string) {
  return href === "/" ? path === "/" || path.startsWith("/t/") : path.startsWith(href);
}
