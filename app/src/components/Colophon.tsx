import Link from "next/link";
import { EXPLORER, LAUNCHPAD, MIGRATOR, NETWORK_LABEL, POOL, SWAP_HELPER } from "@/lib/config";
import { shortAddress } from "@/lib/format";
import { Mark } from "./Mark";
import { Redacted } from "./Redacted";

const REPO = "https://github.com/MezonQuark47/hushcurve";

const CONTRACTS = [
  { label: "Launchpad", address: LAUNCHPAD },
  { label: "Migrator", address: MIGRATOR },
  { label: "PrivateSwap", address: SWAP_HELPER },
  { label: "STRK20 pool", address: POOL },
].filter((c) => c.address && BigInt(c.address) !== 0n);

export function Colophon() {
  return (
    <footer className="page">
      <div className="colophon">
        <span className="stamp colophon-stamp">Testnet · no real value</span>

        <div className="colophon-grid">
          <div className="colophon-brand">
            <Link href="/" className="wordmark" aria-label="Hushcurve home">
              <em>Hush</em>curve
              <Mark />
            </Link>
            <p className="colophon-motto">
              Public charts. <Redacted chars={3.2} label="Private" /> <em>wallets.</em>
            </p>
            <p className="colophon-about">
              Bonding-curve token launches on Starknet. Price, volume and market cap stay public; trades through the STRK20
              privacy pool carry no wallet.
            </p>
          </div>

          <nav className="colophon-col" aria-label="Trade">
            <span className="kicker">Trade</span>
            <Link href="/">Tokens</Link>
            <Link href="/launch">Launch a token</Link>
            <Link href="/vault">Private balance</Link>
            <Link href="/stats">Stats</Link>
          </nav>

          <nav className="colophon-col" aria-label="Learn">
            <span className="kicker">Learn</span>
            <Link href="/method">How it works</Link>
            <a href={`${REPO}/blob/main/SECURITY.md`} target="_blank" rel="noreferrer">
              Security
            </a>
            <a href={REPO} target="_blank" rel="noreferrer">
              Source code
            </a>
            <a href="https://strk20.starknet.io" target="_blank" rel="noreferrer">
              STRK20
            </a>
          </nav>

          <div className="colophon-col">
            <span className="kicker">Contracts on {NETWORK_LABEL}</span>
            <dl className="colophon-contracts">
              {CONTRACTS.map((c) => (
                <div key={c.label}>
                  <dt>{c.label}</dt>
                  <dd>
                    <a className="mono" href={`${EXPLORER}/contract/${c.address}`} target="_blank" rel="noreferrer">
                      {shortAddress(c.address)}
                    </a>
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </div>

        <div className="colophon-base">
          <span>Starknet {NETWORK_LABEL} testnet. Tokens and STRK here have no real value.</span>
          <span>Open source, MIT licence</span>
        </div>
      </div>
    </footer>
  );
}
