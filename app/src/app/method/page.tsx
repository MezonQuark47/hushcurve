import type { Metadata } from "next";
import {
  CURVE_SUPPLY,
  EXPLORER,
  IS_DEPLOYED,
  LAUNCHPAD,
  LP_RESERVE,
  MIGRATOR,
  NETWORK_LABEL,
  POOL,
  QUOTE,
  QUOTE_SYMBOL,
  SWAP_HELPER,
} from "@/lib/config";
import { GRADUATION_SURPLUS } from "@/lib/curve";
import { compact } from "@/lib/format";

export const metadata: Metadata = { title: "How it works" };

const ROWS = [
  ["Who bought or sold", "Hidden", "A relayer submits the trade from the pool. No wallet signs anything visible on-chain."],
  ["Who launched a token", "Hidden", "A private launch also comes from the pool. The creator field on-chain is zero."],
  ["Dev holdings", "Hidden", "The creator's tokens go into an encrypted note, so there is no dev wallet to track."],
  ["Trade size and price", "Public", "Open notes carry their amount in plaintext. The curve state is a public contract."],
  ["Volume, market cap, curve progress", "Public", "Everything a chart needs is public."],
  ["Shielding funds", "Public", "Shielding shows your address and the amount, once. Trading from the pool does not."],
  ["Unshielding", "Public", "The destination address and amount are visible."],
];

export default function MethodPage() {
  return (
    <article className="article">
      <span className="kicker">Docs</span>
      <h1>How it works</h1>
      <p className="lede">
        A bonding curve is a price that moves with supply. Hushcurve keeps that price, and every trade that moves it, in
        plain view. What it drops is the link between a trade and the wallet behind it.
      </p>

      <h2>What is public and what is hidden</h2>
      <table className="ledger compare">
        <thead>
          <tr>
            <th>Fact</th>
            <th>On-chain</th>
            <th>Why</th>
          </tr>
        </thead>
        <tbody>
          {ROWS.map(([fact, state, why]) => (
            <tr key={fact}>
              <td>{fact}</td>
              <td className={state === "Public" ? "" : "mono"}>{state}</td>
              <td className="muted">{why}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>A private trade, step by step</h2>
      <p>
        Your wallet builds a STRK20 transaction with three actions: withdraw {QUOTE_SYMBOL} from your notes to the launchpad, open an
        empty note for the token you are buying, and call the launchpad. The wallet proves it, a relayer submits it, and the
        pool runs it in one go.
      </p>
      <figure className="flow">
        <svg viewBox="0 0 760 170" role="img" aria-label={`Pool sends ${QUOTE_SYMBOL} to the launchpad, which sends tokens back into an open note`}>
          <defs>
            <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
              <path d="M0 0 L10 5 L0 10 z" fill="var(--ink)" />
            </marker>
          </defs>
          <rect x="10" y="50" width="140" height="70" fill="var(--paper)" stroke="var(--ink)" />
          <text x="80" y="80" textAnchor="middle">Your wallet</text>
          <text x="80" y="98" textAnchor="middle" className="label">proves the trade</text>

          <rect x="268" y="50" width="140" height="70" fill="var(--paper)" stroke="var(--ink)" />
          <text x="338" y="80" textAnchor="middle">STRK20 pool</text>
          <text x="338" y="98" textAnchor="middle" className="label">spends your notes</text>

          <rect x="610" y="50" width="140" height="70" fill="var(--ink)" stroke="var(--ink)" />
          <text x="680" y="80" textAnchor="middle" style={{ fill: "var(--paper)" }}>Launchpad</text>
          <text x="680" y="98" textAnchor="middle" className="label" style={{ fill: "var(--rule)" }}>
            prices the curve
          </text>

          <line x1="150" y1="85" x2="265" y2="85" stroke="var(--ink)" strokeWidth="1.5" markerEnd="url(#arrow)" />
          <text x="208" y="74" textAnchor="middle" className="label">proof + relayer</text>

          <line x1="408" y1="70" x2="607" y2="70" stroke="var(--ink)" strokeWidth="1.5" markerEnd="url(#arrow)" />
          <text x="509" y="60" textAnchor="middle" className="label">{QUOTE_SYMBOL} in</text>

          <line x1="610" y1="104" x2="411" y2="104" stroke="var(--ink)" strokeWidth="1.5" markerEnd="url(#arrow)" />
          <text x="509" y="124" textAnchor="middle" className="label">tokens into your open note</text>

          <text x="380" y="158" textAnchor="middle" className="label">
            all in one transaction · the launchpad never learns who you are
          </text>
        </svg>
      </figure>
      <p>
        The launchpad sees money arrive from the pool and tells the pool where the tokens go: into the note your wallet
        opened. Selling runs the same path in reverse. A private buy that takes the last tokens on a curve spends exactly
        what they cost, so there is never change to send back.
      </p>

      <h2>The bonding curve</h2>
      <p>
        Every token has one billion supply. {compact(CURVE_SUPPLY)} are sold along a constant-product curve over virtual reserves; the
        other {compact(LP_RESERVE)} wait for graduation.
      </p>
      <p>
        Each trade pays 1%. 70% of that goes to the token&apos;s creator and 30% to Hushcurve: 0.7% and 0.3%
        of every trade. The split is fixed in the contract, so it cannot be changed under a creator. A public creator
        claims to their address. A private creator claims into a shielded note with a key that only their browser holds;
        each claim spends one key and commits to the next, so nothing on-chain ever points back at them.
      </p>
      <p>
        Anti-snipe: right after launch the fee starts at 99% and falls to 1% over 20 seconds, and in that window one order
        can take at most 5.5% of supply. The cap is per order, not per wallet, because wallets are exactly what a private
        launchpad cannot see. The fee above 1% goes to Hushcurve only, so a creator gains nothing by sniping their own
        launch. The creator&apos;s dev buy, made in the same transaction as the launch, pays the normal 1% and stops at 5%
        of supply.
      </p>

      <h2>Graduation</h2>
      <p>
        When the last curve token is bought, trading stops and anyone can graduate the token. The {compact(LP_RESERVE)} reserved
        tokens go into a single full-range Ekubo position with the {QUOTE_SYMBOL} that matches the curve&apos;s last price, so the
        pool opens where the curve stopped.{" "}
        {GRADUATION_SURPLUS
          ? "The curve raises slightly more than that; the difference is split 70/30 like a fee."
          : "The curve raises just under what that takes, so every unit it raised goes into the pool."}
        {" "}The migrator holding the position has no way to withdraw it, so the liquidity is locked for
        good. The pool&apos;s 1% fee keeps paying out: on the {QUOTE_SYMBOL} side 70% to the creator and 30% to Hushcurve, and the
        token side is burned.
      </p>
      <p>
        Trading carries on from the same token page: the order slip switches to that Ekubo pool and quotes from
        Ekubo&apos;s router. Private orders still work after graduation, through a STRK20 helper that swaps against the pool
        and pays into a note.
      </p>
      <p>
        The migrator is also the Ekubo extension of each pool it creates, and it refuses to let anyone else open one.
        Without that, someone could open the pool early at a silly price and skim the deposit at graduation. The
        launchpad&apos;s migrator was set once and can never be changed.
      </p>

      <h2>Wallets</h2>
      <p>
        Private trades need a wallet that holds STRK20 notes and generates the proofs itself. Ready does this today and is what
        Hushcurve is built around: it registers your viewing key, shields your funds, proves each trade and hands it to a relayer.
        The relayer charges a small fee from your shielded STRK, about 2 STRK per trade on Sepolia. Xverse speaks the same
        API but registers from its own screen. Any other Starknet wallet can still trade publicly.
      </p>

      <h2>Limits worth knowing</h2>
      <ul>
        <li>Amounts are public. A very distinctive size right after a distinctive deposit can be matched by timing.</li>
        <li>Shielding and withdrawing are public steps. Keep some distance between them and your trades.</li>
        <li>
          Snipers do not need your identity to front-run a launch. The anti-snipe fee makes it expensive, not impossible; a
          sealed opening auction is on the roadmap.
        </li>
        <li>This deployment is on {NETWORK_LABEL} and has not been audited.</li>
      </ul>

      <h2>Contracts</h2>
      <p className="addresses">
        Launchpad:{" "}
        {IS_DEPLOYED ? (
          <a href={`${EXPLORER}/contract/${LAUNCHPAD}`} target="_blank" rel="noreferrer">
            {LAUNCHPAD}
          </a>
        ) : (
          "not deployed yet"
        )}
        <br />
        Ekubo migrator:{" "}
        <a href={`${EXPLORER}/contract/${MIGRATOR}`} target="_blank" rel="noreferrer">
          {MIGRATOR}
        </a>
        <br />
        Private swap helper:{" "}
        <a href={`${EXPLORER}/contract/${SWAP_HELPER}`} target="_blank" rel="noreferrer">
          {SWAP_HELPER}
        </a>
        <br />
        STRK20 pool:{" "}
        <a href={`${EXPLORER}/contract/${POOL}`} target="_blank" rel="noreferrer">
          {POOL}
        </a>
        <br />
        Quote token ({QUOTE_SYMBOL}):{" "}
        <a href={`${EXPLORER}/contract/${QUOTE}`} target="_blank" rel="noreferrer">
          {QUOTE}
        </a>
      </p>
    </article>
  );
}
