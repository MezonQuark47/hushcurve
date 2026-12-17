"use client";
import Link from "next/link";
import { useState } from "react";
import { useFeedContext } from "@/components/FeedProvider";
import { Sigil } from "@/components/Sigil";
import { usePrivateBalances, usePublicBalance } from "@/hooks/data";
import { READY_STORE_URL, Setup } from "@/components/Setup";
import { shield, unshield } from "@/lib/actions";
import { BASE_ASSETS, ONE, SHIELDED_TOKENS, STRK } from "@/lib/config";
import { amountInput, compact, fromUnits, toUnits } from "@/lib/format";
import { submit } from "@/state/jobs";
import { useWallet } from "@/state/wallet";

export default function VaultPage() {
  const { address, strk20, registered, strk20Note } = useWallet();
  const { feed } = useFeedContext();
  const tokens = feed?.tokens ?? [];
  const shielded = usePrivateBalances([...SHIELDED_TOKENS, ...tokens.map((t) => t.address)]);
  const walletStrk = usePublicBalance(STRK);

  const [inAsset, setInAsset] = useState(BASE_ASSETS[0]);
  const walletIn = usePublicBalance(inAsset.address);
  const [shieldAmount, setShieldAmount] = useState("");
  const [outToken, setOutToken] = useState(BASE_ASSETS[0].address);
  const [outAmount, setOutAmount] = useState("");

  const held = tokens.filter((t) => shielded.get(t.address) > 0n);
  const outBase = BASE_ASSETS.find((a) => a.address === outToken);
  const outSymbol = outBase ? outBase.symbol : `$${tokens.find((t) => t.address === outToken)?.symbol ?? ""}`;
  // Launch tokens have 18 decimals; base assets carry their own.
  const outDecimals = outBase?.decimals ?? 18;

  // Shielding is a normal transaction, and on Starknet its fee is paid in STRK.
  const gasReserve = BigInt(inAsset.address) === BigInt(STRK) ? ONE : 0n;
  const shieldable = walletIn.balance > gasReserve ? walletIn.balance - gasReserve : 0n;
  const shieldUnits = toUnits(shieldAmount, inAsset.decimals);
  const overWallet = walletIn.ready && shieldUnits !== null && shieldUnits > walletIn.balance;
  const noGasLeft = walletIn.ready && shieldUnits !== null && !overWallet && shieldUnits > shieldable;
  const outUnits = toUnits(outAmount, outDecimals);
  const overShielded = shielded.ready && outUnits !== null && outUnits > shielded.get(outToken);

  async function doShield() {
    const amount = toUnits(shieldAmount, inAsset.decimals);
    if (!amount) return;
    if (await submit(`Shield ${shieldAmount} ${inAsset.symbol}`, { kind: "private", actions: shield(inAsset.address, amount) })) {
      setShieldAmount("");
      void shielded.refresh();
      void walletIn.refresh();
      void walletStrk.refresh();
    }
  }

  async function doUnshield() {
    const amount = toUnits(outAmount, outDecimals);
    if (!amount || !address) return;
    if (await submit(`Unshield ${outSymbol}`, { kind: "private", actions: unshield(outToken, amount, address) })) {
      setOutAmount("");
      void shielded.refresh();
      void walletIn.refresh();
      void walletStrk.refresh();
    }
  }

  const intro = (
    <>
      <span className="kicker">STRK20 privacy pool</span>
      <h1>Private balance</h1>
      <p className="intro muted" style={{ maxWidth: "34em" }}>
        Your shielded balances in the STRK20 privacy pool. Only your wallet can read them; on-chain they are encrypted
        notes.
      </p>
    </>
  );
  const setup = (
    <Setup
      walletStrk={walletStrk.balance}
      shieldedStrk={shielded.ready ? shielded.get(STRK) : null}
      onRegistered={() => void shielded.refresh()}
    />
  );

  if (!address) {
    return (
      <div className="vault">
        <div>
          {intro}
          {setup}
        </div>
        <aside className="preview-card">
          <span className="kicker">Why the wallet holds the keys</span>
          <p style={{ fontSize: 14, color: "var(--ink-2)" }}>
            Your private balance is a set of encrypted notes. Ready keeps the key that opens them and generates the proof for
            each trade on your device. Hushcurve only asks the wallet for totals.
          </p>
        </aside>
      </div>
    );
  }

  if (strk20 === false) {
    return (
      <div className="empty">
        <h3>This wallet doesn&apos;t support STRK20 yet.</h3>
        <p>It can trade publicly, but private trading needs a STRK20 wallet such as Ready.</p>
        <a className="btn" href={READY_STORE_URL} target="_blank" rel="noreferrer">
          Get Ready X
        </a>
        <p style={{ marginTop: 18 }}>
          <Link href="/" className="link">
            Or trade publicly
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div className="vault">
      <div>
        {intro}
        {strk20Note && registered !== false && <p className="warn">{strk20Note}</p>}
        {setup}

        <table className="ledger">
          <thead>
            <tr>
              <th>Asset</th>
              <th className="num">Shielded</th>
            </tr>
          </thead>
          <tbody>
            {BASE_ASSETS.map((a) => (
              <tr key={a.address}>
                <td>
                  <span className="token-cell">
                    <Sigil address={a.address} symbol={a.symbol.slice(0, 1)} size={36} />
                    <span className="name">{a.name}</span>
                  </span>
                </td>
                <td className="num">
                  {shielded.ready ? `${fromUnits(shielded.get(a.address), 4, a.decimals)} ${a.symbol}` : "—"}
                </td>
              </tr>
            ))}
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
        {!shielded.ready && !shielded.error && (
          <p className="muted" style={{ fontSize: 13, marginTop: 14 }}>
            Waiting for your wallet. If Ready is locked, unlock it to see your shielded balances.
          </p>
        )}
      </div>

      <div className="vault-forms">
        <section className="slip">
          <span className="kicker">Shield</span>
          <p className="muted" style={{ fontSize: 13, margin: "6px 0 14px" }}>
            Moves funds from your wallet into the privacy pool. This step is public: your address and the amount are visible once.
            What you do after that is not.
          </p>
          {BASE_ASSETS.length > 1 && (
            <select
              className="input"
              value={inAsset.address}
              onChange={(e) => setInAsset(BASE_ASSETS.find((a) => a.address === e.target.value) ?? BASE_ASSETS[0])}
              style={{ marginBottom: 10 }}
            >
              {BASE_ASSETS.map((a) => (
                <option key={a.address} value={a.address}>
                  {a.symbol}
                </option>
              ))}
            </select>
          )}
          <div className="amount-row">
            <input
              className="input big"
              inputMode="decimal"
              placeholder="0.0"
              value={shieldAmount}
              onChange={(e) => setShieldAmount(amountInput(e.target.value))}
            />
            <span className="unit">{inAsset.symbol}</span>
          </div>
          <div className="chips">
            <button
              onClick={() => setShieldAmount(fromUnits(shieldable, 4, inAsset.decimals).replace(/,/g, ""))}
              title={gasReserve ? "Leaves 1 STRK in the wallet to pay for the transaction" : undefined}
            >
              Max {fromUnits(shieldable, 2, inAsset.decimals)}
            </button>
          </div>
          {overWallet && <p className="warn">More than your wallet holds.</p>}
          {noGasLeft && <p className="warn">Leave about 1 STRK in the wallet to pay for this transaction.</p>}
          <button className="btn wide" onClick={doShield} disabled={!shieldUnits || overWallet || noGasLeft}>
            Shield {inAsset.symbol}
          </button>
        </section>

        <section className="slip">
          <span className="kicker">Unshield</span>
          <p className="muted" style={{ fontSize: 13, margin: "6px 0 14px" }}>
            Moves funds from the privacy pool back to your wallet. The amount and your address are visible.
          </p>
          <select className="input" value={outToken} onChange={(e) => setOutToken(e.target.value)} style={{ marginBottom: 10 }}>
            {BASE_ASSETS.map((a) => (
              <option key={a.address} value={a.address}>
                {a.symbol}
              </option>
            ))}
            {held.map((t) => (
              <option key={t.address} value={t.address}>
                ${t.symbol}
              </option>
            ))}
          </select>
          <div className="amount-row">
            <input
              className="input big"
              inputMode="decimal"
              placeholder="0.0"
              value={outAmount}
              onChange={(e) => setOutAmount(amountInput(e.target.value))}
            />
            <span className="unit">{outSymbol}</span>
          </div>
          <div className="chips">
            <button onClick={() => setOutAmount(fromUnits(shielded.get(outToken), outDecimals, outDecimals).replace(/,/g, ""))}>All</button>
          </div>
          {overShielded && <p className="warn">More than you have shielded.</p>}
          <button className="btn wide ghost" onClick={doUnshield} disabled={!outUnits || overShielded}>
            Unshield to wallet
          </button>
        </section>

      </div>
    </div>
  );
}
