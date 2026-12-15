"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { privateBuy, privateSell, publicBuy, publicSell } from "@/lib/actions";
import { BPS, STRK } from "@/lib/config";
import { afterBuy, afterSell, feeAt, priceMove, quoteBuy, quoteSell, type CurveState } from "@/lib/curve";
import { compact, fromUnits, percent, strk, toUnits } from "@/lib/format";
import { readConfig, readCurve, readFeeBps, type OnChainConfig } from "@/lib/rpc";
import { Graduation } from "./Graduation";
import type { TokenRow } from "@/lib/types";
import { usePrivateBalances, usePublicBalance } from "@/hooks/data";
import { submit } from "@/state/jobs";
import { useWallet } from "@/state/wallet";

const SLIPPAGE_BPS = 200n;
// The opening tax falls every second and the block clock is not ours, so leave more room.
const OPENING_SLIPPAGE_BPS = 500n;
const BUY_CHIPS = ["1", "5", "10", "25"];
const SELL_CHIPS = [25n, 50n, 100n];

export function TradePanel({ token, onSettled }: { token: TokenRow; onSettled: () => void }) {
  const { account, address, strk20, registered, openPicker } = useWallet();
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [route, setRoute] = useState<"private" | "public">("private");
  const [amount, setAmount] = useState("");
  const [config, setConfig] = useState<Pick<OnChainConfig, "feeBps" | "snipeWindow" | "snipeStartBps"> | null>(null);
  const [now, setNow] = useState(() => Date.now() / 1000);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    readConfig()
      .then(setConfig)
      .catch(() => {});
  }, []);

  const opensAt = token.launchedAt + (config?.snipeWindow ?? 0);
  const inOpening = !!config && config.snipeStartBps > config.feeBps && now < opensAt;
  useEffect(() => {
    if (!inOpening) return;
    const t = setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => clearInterval(t);
  }, [inOpening]);

  const baseFee = config?.feeBps ?? 100n;
  const feeBps = config ? feeAt(config, token.launchedAt, now) : baseFee;
  const slippage = inOpening ? OPENING_SLIPPAGE_BPS : SLIPPAGE_BPS;

  useEffect(() => {
    if (strk20 === false) setRoute("public");
  }, [strk20]);

  const shielded = usePrivateBalances([STRK, token.address]);
  const walletStrk = usePublicBalance(STRK);
  const walletToken = usePublicBalance(token.address);

  const curve: CurveState = {
    virtualQuote: BigInt(token.virtualQuote),
    virtualTokens: BigInt(token.virtualTokens),
    realQuote: BigInt(token.realQuote),
    tokensLeft: BigInt(token.tokensLeft),
  };

  const units = toUnits(amount);
  const available =
    route === "private"
      ? shielded.get(side === "buy" ? STRK : token.address)
      : side === "buy"
        ? walletStrk.balance
        : walletToken.balance;

  const preview = useMemo(() => {
    if (!units) return null;
    if (side === "buy") {
      const fill = quoteBuy(curve, units, feeBps);
      return fill && { out: fill.tokensOut, fee: fill.fee, refund: fill.refund, move: priceMove(curve, afterBuy(curve, fill)) };
    }
    const fill = quoteSell(curve, units, feeBps);
    return fill && { out: fill.quoteOut, fee: fill.fee, refund: 0n, move: priceMove(curve, afterSell(curve, units, fill)) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [units, side, feeBps, token.virtualQuote, token.virtualTokens, token.tokensLeft]);

  const trading = token.phase === "trading";
  const overBalance = units !== null && address !== null && units > available;
  const canSubmit = trading && !!preview && !busy && !overBalance;
  const outUnit = side === "buy" ? `$${token.symbol}` : "STRK";
  const inUnit = side === "buy" ? "STRK" : `$${token.symbol}`;

  async function send() {
    if (!account || !address) return openPicker();
    if (!units) return;
    setNotice(null);
    setBusy(true);
    try {
      // Quote again against the chain right before signing; the feed can lag a block.
      // The fee comes from the chain too: the opening tax only ever falls from here,
      // and this browser's clock may not match the block clock.
      const [live, chainFee] = await Promise.all([readCurve(token.address), readFeeBps(token.address).catch(() => null)]);
      if (live.phase !== 1) {
        setNotice("This curve stopped trading a moment ago. Nothing was sent.");
        onSettled();
        return;
      }
      const fresh: CurveState = live;
      const fee = chainFee ?? (config ? feeAt(config, token.launchedAt, Date.now() / 1000) : baseFee);
      let ok = false;
      if (side === "buy") {
        const fill = quoteBuy(fresh, units, fee);
        if (!fill) return;
        const minOut = (fill.tokensOut * (BPS - slippage)) / BPS;
        const label = `Buy $${token.symbol}`;
        ok =
          route === "private"
            ? await submit(label, {
                kind: "private",
                actions: privateBuy({
                  token: token.address,
                  quoteIn: units,
                  minOut,
                  recipient: address,
                  completesCurve: fill.completes,
                }),
              })
            : await submit(label, { kind: "public", calls: publicBuy(token.address, units, minOut) });
      } else {
        const fill = quoteSell(fresh, units, fee);
        if (!fill) return;
        const minOut = (fill.quoteOut * (BPS - slippage)) / BPS;
        const label = `Sell $${token.symbol}`;
        ok =
          route === "private"
            ? await submit(label, {
                kind: "private",
                actions: privateSell({ token: token.address, tokensIn: units, minOut, recipient: address }),
              })
            : await submit(label, { kind: "public", calls: publicSell(token.address, units, minOut) });
      }
      if (ok) {
        setAmount("");
        onSettled();
        void shielded.refresh();
        void walletStrk.refresh();
        void walletToken.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  function chipValue(pct: bigint) {
    const v = (available * pct) / 100n;
    setAmount(fromUnits(v, 18).replace(/,/g, ""));
  }

  return (
    <aside className="slip" aria-label="Order slip">
      {trading && (
      <div className="slip-tabs" role="group" aria-label="Side">
        <button aria-pressed={side === "buy"} onClick={() => setSide("buy")}>
          Buy
        </button>
        <button aria-pressed={side === "sell"} onClick={() => setSide("sell")}>
          Sell
        </button>
      </div>
      )}

      {!trading && <Graduation token={token} onSettled={onSettled} />}
      {trading && inOpening && (
        <p className="opening">
          <b>Opening tax {(Number(feeBps) / 100).toFixed(1)}%</b> falling to {Number(baseFee) / 100}% in{" "}
          {Math.max(0, Math.ceil(opensAt - now))}s. Buying in the first minute costs more, which is the point.
        </p>
      )}

      {trading && (
        <>
        <label className="field">
          <span className="kicker">You pay</span>
          <div className="amount-row">
            <input
              className="input big"
              inputMode="decimal"
              placeholder="0.0"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              disabled={!trading}
            />
            <span className="unit">{inUnit}</span>
          </div>
        </label>
        <div className="chips">
          {side === "buy"
            ? BUY_CHIPS.map((c) => (
                <button key={c} onClick={() => setAmount(c)} disabled={!trading}>
                  {c} STRK
                </button>
              ))
            : SELL_CHIPS.map((p) => (
                <button key={String(p)} onClick={() => chipValue(p)} disabled={!trading || available === 0n}>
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
            <b>Through the pool</b>
            <span>Pays from your shielded balance. No wallet on the tape.</span>
          </label>
          <label>
            <input type="radio" name="route" checked={route === "public"} onChange={() => setRoute("public")} />
            <b>From my wallet</b>
            <span>Ordinary transaction. Your address is on it.</span>
          </label>
        </div>
        {address && route === "private" && (strk20 === false || registered === false || (shielded.ready && shielded.get(STRK) === 0n)) && (
          <p className="disclosure">
            Private orders pay from STRK you have shielded with Ready.{" "}
            <Link className="link" href="/vault">
              Set it up in the vault
            </Link>
          </p>
        )}

        <dl className="receipt">
          <div>
            <dt>You receive</dt>
            <dd>{preview ? `${side === "buy" ? compact(preview.out) : strk(preview.out, 4)} ${outUnit}` : "—"}</dd>
          </div>
          <div>
            <dt>Fee</dt>
            <dd>{preview ? `${strk(preview.fee, 4)} STRK (${(Number(feeBps) / 100).toFixed(feeBps % 100n ? 1 : 0)}%)` : `${Number(feeBps) / 100}%`}</dd>
          </div>
          <div>
            <dt>Moves the price</dt>
            <dd>{preview ? `${preview.move > 0 ? "+" : ""}${percent(preview.move)}` : "—"}</dd>
          </div>
          <div>
            <dt>Worst case</dt>
            <dd>
              {preview
                ? `${side === "buy" ? compact((preview.out * (BPS - slippage)) / BPS) : strk((preview.out * (BPS - slippage)) / BPS, 4)} ${outUnit}`
                : "—"}
            </dd>
          </div>
          {preview && preview.refund > 0n && (
            <div>
              <dt>Change back</dt>
              <dd>{strk(preview.refund, 4)} STRK</dd>
            </div>
          )}
          {route === "private" && (
            <div title="Charged by the wallet's relayer from your shielded STRK, not by Hushcurve.">
              <dt>Wallet relay fee</dt>
              <dd>≈ 2 STRK, from the pool</dd>
            </div>
          )}
        </dl>

        <p className="disclosure">
          {route === "private"
            ? `On the tape: ${preview ? (side === "buy" ? `${strk(units ?? 0n)} STRK → ${compact(preview.out)} $${token.symbol}` : `${compact(units ?? 0n)} $${token.symbol} → ${strk(preview.out)} STRK`) : "the size and the time"}. Not on the tape: who.`
            : "On the tape: the size, the time and your address."}
        </p>

        {overBalance && (
          <p className="warn">
            More than you hold {route === "private" ? "in the pool" : "in your wallet"}.
            {route === "private" && side === "buy" ? " Shield some STRK in the Vault first." : ""}
          </p>
        )}

        {notice && <p className="warn">{notice}</p>}

        <button className="btn wide" onClick={send} disabled={address ? !canSubmit : false}>
          {!address ? "Connect a wallet" : busy ? "Working…" : side === "buy" ? `Buy $${token.symbol}` : `Sell $${token.symbol}`}
        </button>

        </>
      )}

      {address && (
        <div className="holdings">
          <div>
            <span className="kicker">In the pool</span>
            <strong>{strk(shielded.get(STRK))} STRK</strong>
            <strong>{compact(shielded.get(token.address))} ${token.symbol}</strong>
          </div>
          <div>
            <span className="kicker">In your wallet</span>
            <strong>{strk(walletStrk.balance)} STRK</strong>
            <strong>{compact(walletToken.balance)} ${token.symbol}</strong>
          </div>
        </div>
      )}
    </aside>
  );
}
