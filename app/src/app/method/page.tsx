import type { Metadata } from "next";
import { EXPLORER, IS_DEPLOYED, LAUNCHPAD, MIGRATOR, POOL, STRK } from "@/lib/config";

export const metadata: Metadata = { title: "Method" };

const ROWS = [
  ["Who bought or sold", "Withheld", "The pool submits the order through a relayer. No wallet signs anything the chain can see."],
  ["Who launched a token", "Withheld", "A private filing comes from the pool too. The creator field on-chain is zero."],
  ["Where the creator's tokens are", "Withheld", "They land in an encrypted note, so there is no dev wallet to watch."],
  ["Trade size and price", "Public", "Open notes carry their amount in plaintext. The curve state is a public contract."],
  ["Volume, market cap, progress", "Public", "Everything a chart needs stays on the tape."],
  ["Putting STRK into the pool", "Public", "Shielding shows your address and the amount, once. Spending from the pool does not."],
  ["Taking funds out of the pool", "Public", "The destination address and amount are visible on the way out."],
];

export default function MethodPage() {
  return (
    <article className="article">
      <span className="kicker">How it works</span>
      <h1>The method</h1>
      <p className="lede">
        A bonding curve is a price that moves with supply. Hushcurve keeps that price, and every trade that moves it, in
        plain view. What it drops is the link between a trade and the wallet behind it.
      </p>

      <h2>What the chain shows, and what it does not</h2>
      <table className="ledger compare">
        <thead>
          <tr>
            <th>Fact</th>
            <th>On the tape</th>
            <th>Why</th>
          </tr>
        </thead>
        <tbody>
          {ROWS.map(([fact, state, why]) => (
            <tr key={fact}>
              <td>{fact}</td>
              <td className={state === "Public" ? "" : "mono"}>{state === "Public" ? "Public" : "Withheld"}</td>
              <td className="muted">{why}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>One private order, start to finish</h2>
      <p>
        Your wallet builds a STRK20 transaction with three actions: withdraw STRK from your notes to the launchpad, open an
        empty note for the token you are buying, and call the launchpad. The wallet proves it, a relayer submits it, and the
        pool runs it in one go.
      </p>
      <figure className="flow">
        <svg viewBox="0 0 760 170" role="img" aria-label="Pool sends STRK to the launchpad, which sends tokens back into an open note">
          <defs>
            <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
              <path d="M0 0 L10 5 L0 10 z" fill="var(--ink)" />
            </marker>
          </defs>
          <rect x="10" y="50" width="140" height="70" fill="var(--paper)" stroke="var(--ink)" />
          <text x="80" y="80" textAnchor="middle">Your wallet</text>
          <text x="80" y="98" textAnchor="middle" className="label">proves the order</text>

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
          <text x="509" y="60" textAnchor="middle" className="label">STRK in</text>

          <line x1="610" y1="104" x2="411" y2="104" stroke="var(--ink)" strokeWidth="1.5" markerEnd="url(#arrow)" />
          <text x="509" y="124" textAnchor="middle" className="label">tokens into your open note</text>

          <text x="380" y="158" textAnchor="middle" className="label">
            all in one transaction · the launchpad never learns who you are
          </text>
        </svg>
      </figure>
      <p>
        The launchpad sees money arrive from the pool and tells the pool where the tokens go: into the note your wallet
        opened. Selling runs the same path in reverse. If your buy happens to sell out the curve, the wallet opens a second
        note for the change.
      </p>

      <h2>The curve</h2>
      <p>
        Every token has one billion supply. 800 million are sold along a constant-product curve over virtual reserves; the
        other 200 million wait for graduation. A 1% fee on each trade funds the protocol.
      </p>
      <p>
        For the first minute after a launch the fee starts at 25% and falls to 1%. Bots that buy in the opening block pay
        for the privilege; the creator&apos;s own first buy, made in the same transaction as the launch, pays the normal
        fee.
      </p>

      <h2>Graduation</h2>
      <p>
        When the last curve token is bought, trading stops and anyone can graduate the token. The 200 million reserved
        tokens and every STRK the curve raised go into a single full-range Ekubo position, opened at the ratio of the
        deposit. The migrator holding that position has no way to withdraw it, so the liquidity is locked for good.
      </p>
      <p>
        The migrator is also the Ekubo extension of each pool it creates, and it refuses to let anyone else open one.
        Without that, someone could open the pool early at a silly price and skim the deposit at graduation. The
        launchpad&apos;s migrator was set once and can never be changed.
      </p>

      <h2>Wallets</h2>
      <p>
        Private orders need a wallet that holds STRK20 notes and builds the proofs itself. Ready does this today and is what
        Hushcurve is built around: it registers your viewing key, shields STRK, proves each order and hands it to a relayer.
        The relayer charges a small fee from your shielded STRK, about 2 STRK per order on Sepolia. Xverse speaks the same
        API but registers from its own screen. Any other Starknet wallet can still trade in the open.
      </p>

      <h2>Limits worth knowing</h2>
      <ul>
        <li>Amounts are public. A very distinctive size right after a distinctive deposit can be matched by timing.</li>
        <li>Shielding and withdrawing are public steps. Keep some distance between them and your trades.</li>
        <li>
          Snipers do not need your identity to front-run a launch. The opening tax makes it expensive, not impossible; a
          sealed opening auction is on the roadmap.
        </li>
        <li>This deployment is on Sepolia and has not been audited.</li>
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
        STRK20 pool:{" "}
        <a href={`${EXPLORER}/contract/${POOL}`} target="_blank" rel="noreferrer">
          {POOL}
        </a>
        <br />
        Quote token (STRK):{" "}
        <a href={`${EXPLORER}/contract/${STRK}`} target="_blank" rel="noreferrer">
          {STRK}
        </a>
      </p>
    </article>
  );
}
