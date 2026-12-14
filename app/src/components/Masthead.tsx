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
            <svg viewBox="0 0 30 22" aria-hidden="true">
              <path d="M1 20 C 9 20, 14 17, 18 10 S 25 2, 29 2" fill="none" stroke="currentColor" strokeWidth="2" />
              <rect x="13" y="9" width="11" height="5" fill="currentColor" transform="rotate(-38 18 11)" />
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
