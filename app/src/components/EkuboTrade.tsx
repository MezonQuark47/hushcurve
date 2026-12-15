"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { BPS, STRK } from "@/lib/config";
import { poolKey, quoteSwap, swapCalls, type PoolKey } from "@/lib/ekubo";
import { compact, fromUnits, strk, toUnits } from "@/lib/format";
import type { TokenRow } from "@/lib/types";
import { usePrivateBalances, usePublicBalance } from "@/hooks/data";
import { submit } from "@/state/jobs";
import { useWallet } from "@/state/wallet";
import { Graduation } from "./Graduation";

const SLIPPAGE_BPS = 200n;
const BUY_CHIPS = ["1", "5", "10", "25"];
const SELL_CHIPS = [25n, 50n, 100n];

/** Trading a graduated token without leaving the page: same slip, the Ekubo pool behind it. */
export function EkuboTrade({ token, onSettled }: { token: TokenRow; onSettled: () => void }) {
  const { account, address, openPicker } = useWallet();
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [amount, setAmount] = useState("");
  const [key, setKey] = useState<PoolKey | null>(null);
  const [quote, setQuote] = useState<{ request: string; out: bigint } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const walletStrk = usePublicBalance(STRK);
  const walletToken = usePublicBalance(token.address);
  const shielded = usePrivateBalances([token.address]);

  useEffect(() => {
    poolKey(token.address)
      .then(setKey)
      .catch(() => setProblem("Could not read this token's Ekubo pool."));
  }, [token.address]);

  const units = toUnits(amount);
  const tokenIn = side === "buy" ? STRK : token.address;
  const tokenOut = side === "buy" ? token.address : STRK;
  const request = units && key ? `${side}:${units}` : null;

  useEffect(() => {
    if (!request || !key || !units) return;
    let alive = true;
    const t = setTimeout(() => {
      quoteSwap(key, tokenIn, units)
        .then((out) => {
          if (!alive) return;
          setQuote({ request, out });
          setProblem(null);
        })
        .catch(() => alive && setProblem("Ekubo did not return a price for that amount."));
    }, 350);
    return () => {
      alive = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request]);

  const out = quote && quote.request === request ? quote.out : null;
  const available = side === "buy" ? walletStrk.balance : walletToken.balance;
  const overBalance = units !== null && address !== null && units > available;
  const minOut = out !== null ? (out * (BPS - SLIPPAGE_BPS)) / BPS : null;
  const poolFee = key ? Math.round((Number(BigInt(key[2])) / 2 ** 128) * 10_000) / 100 : null;
  const canSubmit = out !== null && out > 0n && !busy && !overBalance;
  const outUnit = side === "buy" ? `$${token.symbol}` : "STRK";
  const show = (v: bigint) => (side === "buy" ? compact(v) : strk(v, 4));
  const heldShielded = shielded.get(token.address);

  async function send() {
    if (!account || !address) return openPicker();
    if (!units || !key) return;
    setProblem(null);
    setBusy(true);
    try {
      // Priced again at the latest block right before signing.
      const fresh = await quoteSwap(key, tokenIn, units);
      const min = (fresh * (BPS - SLIPPAGE_BPS)) / BPS;
      const ok = await submit(`${side === "buy" ? "Buy" : "Sell"} $${token.symbol} on Ekubo`, {
        kind: "public",
        calls: swapCalls(key, tokenIn, tokenOut, units, min),
      });
      if (ok) {
        setAmount("");
        onSettled();
        void walletStrk.refresh();
        void walletToken.refresh();
      }
    } catch {
      setProblem("Ekubo did not return a price. Nothing was sent; try again.");
    } finally {
      setBusy(false);
    }
  }

  function chipValue(pct: bigint) {
    setAmount(fromUnits((available * pct) / 100n, 18).replace(/,/g, ""));
  }

  return (
    <aside className="slip" aria-label="Order slip">
      <div className="slip-tabs" role="group" aria-label="Side">
        <button aria-pressed={side === "buy"} onClick={() => setSide("buy")}>
          Buy
        </button>
        <button aria-pressed={side === "sell"} onClick={() => setSide("sell")}>
          Sell
        </button>
      </div>

      <p className="opening">
        <b>Trading on Ekubo.</b> This token graduated, so orders fill against its Ekubo pool, whose liquidity is locked
        for good.
      </p>

      <label className="field">
        <span className="kicker">You pay</span>
        <div className="amount-row">
          <input className="input big" inputMode="decimal" placeholder="0.0" value={amount} onChange={(e) => setAmount(e.target.value)} />
          <span className="unit">{side === "buy" ? "STRK" : `$${token.symbol}`}</span>
        </div>
      </label>
      <div className="chips">
        {side === "buy"
          ? BUY_CHIPS.map((c) => (
              <button key={c} onClick={() => setAmount(c)}>
                {c} STRK
              </button>
            ))
          : SELL_CHIPS.map((p) => (
              <button key={String(p)} onClick={() => chipValue(p)} disabled={available === 0n}>
                {String(p)}%
              </button>
            ))}
      </div>

      <div className="route" role="radiogroup" aria-label="Route">
        <label>
          <input type="radio" name="route" disabled />
          <b>Private</b>
          <span>After graduation this needs a STRK20 swap helper, which is not live on Sepolia yet.</span>
        </label>
        <label>
          <input type="radio" name="route" checked readOnly />
          <b>Public</b>
          <span>A normal Ekubo swap from your wallet. Your address is visible.</span>
        </label>
      </div>

      <dl className="receipt">
        <div>
          <dt>You receive</dt>
          <dd>{out !== null ? `${show(out)} ${outUnit}` : "—"}</dd>
        </div>
        <div>
          <dt>Min. received</dt>
          <dd>{minOut !== null ? `${show(minOut)} ${outUnit}` : "—"}</dd>
        </div>
        <div>
          <dt>Pool fee</dt>
          <dd>{poolFee !== null ? `${poolFee}%, to the locked position` : "—"}</dd>
        </div>
      </dl>

      {heldShielded > 0n && (
        <p className="disclosure">
          You hold {compact(heldShielded)} ${token.symbol} shielded. To sell it here,{" "}
          <Link className="link" href="/vault">
            unshield it
          </Link>{" "}
          first.
        </p>
      )}
      {overBalance && <p className="warn">Not enough balance in your wallet.</p>}
      {problem && <p className="warn">{problem}</p>}

      <button className="btn wide" onClick={send} disabled={address ? !canSubmit : false}>
        {!address ? "Connect wallet" : busy ? "Submitting…" : `${side === "buy" ? "Buy" : "Sell"} $${token.symbol}`}
      </button>

      {address && (
        <div className="holdings">
          <div>
            <span className="kicker">Wallet</span>
            <strong>{strk(walletStrk.balance)} STRK</strong>
            <strong>{compact(walletToken.balance)} ${token.symbol}</strong>
          </div>
        </div>
      )}

      <Graduation token={token} onSettled={onSettled} />
    </aside>
  );
}
