"use client";
import Link from "next/link";
import { useState } from "react";
import { useFeedContext } from "@/components/FeedProvider";
import { Sigil } from "@/components/Sigil";
import { usePrivateBalances, usePublicBalance } from "@/hooks/data";
import { shield, unshield } from "@/lib/actions";
import { STRK } from "@/lib/config";
import { compact, fromUnits, strk, toUnits } from "@/lib/format";
import { submit } from "@/state/jobs";
import { useWallet } from "@/state/wallet";

export default function VaultPage() {
  const { address, strk20, strk20Note, openPicker } = useWallet();
  const { feed } = useFeedContext();
  const tokens = feed?.tokens ?? [];
  const shielded = usePrivateBalances([STRK, ...tokens.map((t) => t.address)]);
  const walletStrk = usePublicBalance(STRK);

  const [shieldAmount, setShieldAmount] = useState("");
  const [outToken, setOutToken] = useState(STRK);
  const [outAmount, setOutAmount] = useState("");

  const held = tokens.filter((t) => shielded.get(t.address) > 0n);
  const outSymbol = outToken === STRK ? "STRK" : `$${tokens.find((t) => t.address === outToken)?.symbol ?? ""}`;

  async function doShield() {
    const amount = toUnits(shieldAmount);
    if (!amount) return;
    if (await submit(`Shield ${shieldAmount} STRK`, { kind: "private", actions: shield(STRK, amount) })) {
      setShieldAmount("");
      void shielded.refresh();
      void walletStrk.refresh();
    }
  }

  async function doUnshield() {
    const amount = toUnits(outAmount);
    if (!amount || !address) return;
    if (await submit(`Withdraw ${outSymbol}`, { kind: "private", actions: unshield(outToken, amount, address) })) {
      setOutAmount("");
      void shielded.refresh();
      void walletStrk.refresh();
    }
  }

  if (!address) {
    return (
      <div className="empty">
        <h3>The vault opens with a wallet.</h3>
        <p>Shielded balances are read through your wallet. This page never sees your viewing key.</p>
        <button className="btn" onClick={openPicker}>
          Connect a wallet
        </button>
      </div>
    );
  }

  if (strk20 === false) {
    return (
      <div className="empty">
        <h3>This wallet cannot reach the pool.</h3>
        <p>It connects fine, but it does not implement STRK20 yet. Ready on Sepolia does.</p>
        <Link href="/" className="link">
          Trade in the open instead
        </Link>
      </div>
    );
  }

  return (
    <div className="vault">
      <div>
        <span className="kicker">Your shielded balances</span>
        <h1>The vault</h1>
        <p className="intro muted" style={{ maxWidth: "34em" }}>
          What you hold inside the STRK20 pool. Nobody else can read these numbers; they are encrypted notes that only your
          wallet can open.
        </p>
        {strk20Note && <p className="warn">{strk20Note}</p>}

        <table className="ledger">
          <thead>
            <tr>
              <th>Asset</th>
              <th className="num">In the pool</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <span className="token-cell">
                  <Sigil address={STRK} symbol="S" size={36} />
                  <span className="name">Starknet Token</span>
                </span>
              </td>
              <td className="num">{strk(shielded.get(STRK), 4)} STRK</td>
            </tr>
            {held.map((t) => (
              <tr key={t.address}>
                <td>
                  <Link href={`/t/${t.address}`} className="token-cell">
                    <Sigil address={t.address} symbol={t.symbol} image={t.image} size={36} />
                    <span className="name">{t.name}</span>
                  </Link>
                </td>
                <td className="num">
                  {compact(shielded.get(t.address))} ${t.symbol}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {shielded.error && <p className="warn" style={{ marginTop: 14 }}>{shielded.error}</p>}
      </div>

      <div className="vault-forms">
        <section className="slip">
          <span className="kicker">Shield</span>
          <p className="muted" style={{ fontSize: 13, margin: "6px 0 14px" }}>
            Moves STRK from your wallet into the pool. This step is public: your address and the amount show up once. What
            you do after that does not.
          </p>
          <div className="amount-row">
            <input className="input big" inputMode="decimal" placeholder="0.0" value={shieldAmount} onChange={(e) => setShieldAmount(e.target.value)} />
            <span className="unit">STRK</span>
          </div>
          <div className="chips">
            <button onClick={() => setShieldAmount(fromUnits(walletStrk.balance, 18).replace(/,/g, ""))}>
              All {strk(walletStrk.balance)}
            </button>
          </div>
          <button className="btn wide" onClick={doShield} disabled={!toUnits(shieldAmount)}>
            Shield STRK
          </button>
        </section>

        <section className="slip">
          <span className="kicker">Withdraw</span>
          <p className="muted" style={{ fontSize: 13, margin: "6px 0 14px" }}>
            Sends from the pool back to your wallet. The amount and your address are public on the way out.
          </p>
          <select className="input" value={outToken} onChange={(e) => setOutToken(e.target.value)} style={{ marginBottom: 10 }}>
            <option value={STRK}>STRK</option>
            {held.map((t) => (
              <option key={t.address} value={t.address}>
                ${t.symbol}
              </option>
            ))}
          </select>
          <div className="amount-row">
            <input className="input big" inputMode="decimal" placeholder="0.0" value={outAmount} onChange={(e) => setOutAmount(e.target.value)} />
            <span className="unit">{outSymbol}</span>
          </div>
          <div className="chips">
            <button onClick={() => setOutAmount(fromUnits(shielded.get(outToken), 18).replace(/,/g, ""))}>All</button>
          </div>
          <button className="btn wide ghost" onClick={doUnshield} disabled={!toUnits(outAmount)}>
            Withdraw to my wallet
          </button>
        </section>

        <p className="muted" style={{ fontSize: 12.5 }}>
          First time using the pool? Your wallet registers a viewing key with it on your first shield, so notes can be
          sent to you.
        </p>
      </div>
    </div>
  );
}
