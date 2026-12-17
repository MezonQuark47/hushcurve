"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { BPS, ONE, QUOTE, QUOTE_IS_STRK, QUOTE_SYMBOL, RELAYER_FEE, SHIELDED_TOKENS, STRK } from "@/lib/config";
import { poolKey, quoteSwap, swapCalls, type PoolKey } from "@/lib/ekubo";
import { amountInput, compact, fromQuote, fromUnits, quote, strk, toQuote, toUnits } from "@/lib/format";
import { privateSwap } from "@/lib/swap";
import type { TokenRow } from "@/lib/types";
import { usePrivateBalances, usePublicBalance } from "@/hooks/data";
import { submit } from "@/state/jobs";
import { useWallet } from "@/state/wallet";
import { Graduation } from "./Graduation";
import { SlippagePicker, useSlippage } from "./Slippage";

const BUY_CHIPS = ["1", "5", "10", "25"];
const SELL_CHIPS = [25n, 50n, 100n];

/**
 * Trading a graduated token without leaving the page: the same slip, with the Ekubo pool
 * behind it. Private orders go through the PrivateSwap helper, public ones straight to
 * Ekubo's router.
 */
export function EkuboTrade({ token, onSettled }: { token: TokenRow; onSettled: () => void }) {
  const { account, address, strk20, registered, openPicker } = useWallet();
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [route, setRoute] = useState<"private" | "public">("private");
  const [amount, setAmount] = useState("");
  const [key, setKey] = useState<PoolKey | null>(null);
  const [priced, setPriced] = useState<{ request: string; out: bigint } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const slippage = useSlippage((s) => s.bps);

  const walletQuote = usePublicBalance(QUOTE);
  const walletToken = usePublicBalance(token.address);
  const shielded = usePrivateBalances([...SHIELDED_TOKENS, token.address]);

  useEffect(() => {
    if (strk20 === false) setRoute("public");
  }, [strk20]);

  useEffect(() => {
    poolKey(token.address)
      .then(setKey)
      .catch(() => setProblem("Could not read this token's Ekubo pool."));
  }, [token.address]);

  const units = side === "buy" ? toQuote(amount) : toUnits(amount);
  const tokenIn = side === "buy" ? QUOTE : token.address;
  const tokenOut = side === "buy" ? token.address : QUOTE;
  const request = units && key ? `${side}:${units}` : null;

  useEffect(() => {
    if (!request || !key || !units) return;
    let alive = true;
    const t = setTimeout(() => {
      quoteSwap(key, tokenIn, units)
        .then((out) => {
          if (!alive) return;
          setPriced({ request, out });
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

  const out = priced && priced.request === request ? priced.out : null;
  const available =
    route === "private" ? shielded.get(tokenIn) : side === "buy" ? walletQuote.balance : walletToken.balance;
  const balanceKnown = route === "public" || shielded.ready;
  const overBalance = balanceKnown && units !== null && address !== null && units > available;
  // Ready's relayer is paid from shielded STRK, so a private order that uses all of it cannot go out.
  const shieldedStrk = shielded.get(STRK);
  const relayerShort =
    address !== null &&
    route === "private" &&
    shielded.ready &&
    !overBalance &&
    (side === "buy" && QUOTE_IS_STRK ? (units ?? 0n) + RELAYER_FEE > shieldedStrk : shieldedStrk < RELAYER_FEE);
  const minOut = out !== null ? (out * (BPS - slippage)) / BPS : null;
  const poolFee = key ? Math.round((Number(BigInt(key[2])) / 2 ** 128) * 10_000) / 100 : null;
  const canSubmit = out !== null && out > 0n && !busy && !overBalance && !relayerShort;
  const outUnit = side === "buy" ? `$${token.symbol}` : QUOTE_SYMBOL;
  const show = (v: bigint) => (side === "buy" ? compact(v) : quote(v, 4));
  const heldShielded = shielded.get(token.address);

  async function send() {
    if (!account || !address) return openPicker();
    if (!units || !key) return;
    setProblem(null);
    setBusy(true);
    try {
      // Priced again at the latest block right before signing.
      const fresh = await quoteSwap(key, tokenIn, units);
      const min = (fresh * (BPS - slippage)) / BPS;
      const label = `${side === "buy" ? "Buy" : "Sell"} $${token.symbol} on Ekubo`;
      const ok =
        route === "private"
          ? await submit(label, {
              kind: "private",
              actions: privateSwap({ key, tokenIn, tokenOut, amountIn: units, minOut: min, recipient: address }),
            })
          : await submit(label, { kind: "public", calls: swapCalls(key, tokenIn, tokenOut, units, min) });
      if (ok) {
        setAmount("");
        onSettled();
        void shielded.refresh();
        void walletQuote.refresh();
        void walletToken.refresh();
      }
    } catch {
      setProblem("Ekubo did not return a price. Nothing was sent; try again.");
    } finally {
      setBusy(false);
    }
  }

  /** An amount typed for one side means nothing on the other: STRK in, tokens out. */
  function pickSide(next: "buy" | "sell") {
    if (next === side) return;
    setSide(next);
    setAmount("");
  }

  function setMax() {
    const reserve = !QUOTE_IS_STRK ? 0n : route === "private" ? RELAYER_FEE : ONE;
    const total = route === "private" ? shielded.get(QUOTE) : walletQuote.balance;
    setAmount(fromQuote(total > reserve ? total - reserve : 0n, 4).replace(/,/g, ""));
  }

  /** 100% stays exact so no dust is left behind; the smaller chips are cut to four decimals. */
  function chipValue(pct: bigint) {
    setAmount(fromUnits((available * pct) / 100n, pct === 100n ? 18 : 4).replace(/,/g, ""));
  }

  return (
    <aside className="slip" aria-label="Order slip">
      <div className="slip-tabs" role="group" aria-label="Side">
        <button aria-pressed={side === "buy"} onClick={() => pickSide("buy")}>
          Buy
        </button>
        <button aria-pressed={side === "sell"} onClick={() => pickSide("sell")}>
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
          <input className="input big" inputMode="decimal" placeholder="0.0" value={amount} onChange={(e) => setAmount(amountInput(e.target.value))} />
          <span className="unit">{side === "buy" ? QUOTE_SYMBOL : `$${token.symbol}`}</span>
        </div>
      </label>
      <div className="chips">
        {side === "buy"
          ? BUY_CHIPS.map((c) => (
              <button key={c} onClick={() => setAmount(c)}>
                {c} {QUOTE_SYMBOL}
              </button>
            )).concat(
              <button key="max" onClick={setMax} disabled={!address}>
                Max
              </button>,
            )
          : SELL_CHIPS.map((p) => (
              <button key={String(p)} onClick={() => chipValue(p)} disabled={available === 0n}>
                {String(p)}%
              </button>
            ))}
      </div>

      <div className="route" role="radiogroup" aria-label="Route">
        <label>
          <input
            type="radio"
            name="route"
            checked={route === "private"}
            disabled={strk20 === false}
            onChange={() => setRoute("private")}
          />
          <b>Private</b>
          <span>Paid from your shielded balance and swapped by a STRK20 helper. Your wallet stays hidden.</span>
        </label>
        <label>
          <input type="radio" name="route" checked={route === "public"} onChange={() => setRoute("public")} />
          <b>Public</b>
          <span>A normal Ekubo swap from your wallet. Your address is visible.</span>
        </label>
      </div>
      <SlippagePicker />
      {address && route === "private" && (strk20 === false || registered === false || (shielded.ready && shielded.get(QUOTE) === 0n)) && (
        <p className="disclosure">
          Private trades use {QUOTE_SYMBOL} shielded in Ready.{" "}
          <Link className="link" href="/vault">
            Set up private trading
          </Link>
        </p>
      )}

      <dl className="receipt">
        <div>
          <dt>You receive</dt>
          <dd>{out !== null ? `${show(out)} ${outUnit}` : "—"}</dd>
        </div>
        <div>
          <dt>Min. received</dt>
          <dd>{minOut !== null ? `${show(minOut)} ${outUnit}` : "—"}</dd>
        </div>
        <div title={`On the ${QUOTE_SYMBOL} side, 70% goes to the token's creator and 30% to Hushcurve. The token side is burned.`}>
          <dt>Pool fee</dt>
          <dd>{poolFee !== null ? `${poolFee}%` : "—"}</dd>
        </div>
        {route === "private" && (
          <div title="Charged by the wallet's relayer from your shielded STRK, not by Hushcurve.">
            <dt>Relayer fee</dt>
            <dd>≈ 2 STRK, from shielded balance</dd>
          </div>
        )}
      </dl>

      <p className="disclosure">
        {route === "private" ? "Public: amount and time. Hidden: your wallet." : "Public: amount, time and your wallet address."}
      </p>

      {route === "public" && heldShielded > 0n && (
        <p className="disclosure">
          You hold {compact(heldShielded)} ${token.symbol} shielded. Sell it with the private route, or{" "}
          <Link className="link" href="/vault">
            unshield it
          </Link>{" "}
          first.
        </p>
      )}
      {overBalance && (
        <p className="warn">Not enough {route === "private" ? "shielded balance" : "balance in your wallet"}.</p>
      )}
      {relayerShort && (
        <p className="warn">
          {side === "buy" && QUOTE_IS_STRK
            ? `Keep about 2 STRK shielded for the relayer fee${shieldedStrk > RELAYER_FEE ? `: buy with at most ${strk(shieldedStrk - RELAYER_FEE)} STRK` : ""}.`
            : "The relayer fee (about 2 STRK) is paid from shielded STRK. Shield a little STRK first."}
        </p>
      )}
      {problem && <p className="warn">{problem}</p>}

      <button className="btn wide" onClick={send} disabled={address ? !canSubmit : false}>
        {!address ? "Connect wallet" : busy ? "Submitting…" : `${side === "buy" ? "Buy" : "Sell"} $${token.symbol}`}
      </button>

      {address && (
        <div className="holdings">
          <div>
            <span className="kicker">Shielded</span>
            <strong>{shielded.ready ? quote(shielded.get(QUOTE)) : "—"} {QUOTE_SYMBOL}</strong>
            {!QUOTE_IS_STRK && <strong>{shielded.ready ? strk(shieldedStrk) : "—"} STRK</strong>}
            <strong>{shielded.ready ? compact(heldShielded) : "—"} ${token.symbol}</strong>
          </div>
          <div>
            <span className="kicker">Wallet</span>
            <strong>{quote(walletQuote.balance)} {QUOTE_SYMBOL}</strong>
            <strong>{compact(walletToken.balance)} ${token.symbol}</strong>
          </div>
        </div>
      )}

      <Graduation token={token} onSettled={onSettled} />
    </aside>
  );
}
