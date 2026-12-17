"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { privateBuy, privateSell, publicBuy, publicSell } from "@/lib/actions";
import { BPS, MAX_EARLY_BUY, ONE, QUOTE, QUOTE_IS_STRK, QUOTE_SYMBOL, RELAYER_FEE, SHIELDED_TOKENS, STRK } from "@/lib/config";
import { afterBuy, afterSell, feeAt, priceMove, quoteBuy, quoteSell, type CurveState } from "@/lib/curve";
import { amountInput, compact, fromQuote, fromUnits, quote, signedPercent, strk, toQuote, toUnits } from "@/lib/format";
import { readConfig, readCurve, readFeeBps, type OnChainConfig } from "@/lib/rpc";
import { EkuboTrade } from "./EkuboTrade";
import { Graduation } from "./Graduation";
import { SlippagePicker, useSlippage } from "./Slippage";
import type { TokenRow } from "@/lib/types";
import { usePrivateBalances, usePublicBalance } from "@/hooks/data";
import { submit } from "@/state/jobs";
import { useWallet } from "@/state/wallet";

// The opening tax falls every second and the block clock is not ours, so leave more room.
const OPENING_SLIPPAGE_BPS = 500n;
const BUY_CHIPS = ["1", "5", "10", "25"];
const SELL_CHIPS = [25n, 50n, 100n];

/** The curve while it trades, the Ekubo pool once the token has graduated. */
export function TradePanel({ token, onSettled }: { token: TokenRow; onSettled: () => void }) {
  if (token.phase === "graduated") return <EkuboTrade token={token} onSettled={onSettled} />;
  return <CurveTrade token={token} onSettled={onSettled} />;
}

function CurveTrade({ token, onSettled }: { token: TokenRow; onSettled: () => void }) {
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
  const chosen = useSlippage((s) => s.bps);
  const slippage = inOpening && chosen < OPENING_SLIPPAGE_BPS ? OPENING_SLIPPAGE_BPS : chosen;

  useEffect(() => {
    if (strk20 === false) setRoute("public");
  }, [strk20]);

  const shielded = usePrivateBalances([...SHIELDED_TOKENS, token.address]);
  const walletQuote = usePublicBalance(QUOTE);
  const walletToken = usePublicBalance(token.address);

  const curve: CurveState = {
    virtualQuote: BigInt(token.virtualQuote),
    virtualTokens: BigInt(token.virtualTokens),
    realQuote: BigInt(token.realQuote),
    tokensLeft: BigInt(token.tokensLeft),
  };

  const units = side === "buy" ? toQuote(amount) : toUnits(amount);
  const available =
    route === "private"
      ? shielded.get(side === "buy" ? QUOTE : token.address)
      : side === "buy"
        ? walletQuote.balance
        : walletToken.balance;

  const preview = useMemo(() => {
    if (!units) return null;
    if (side === "buy") {
      const fill = quoteBuy(curve, units, feeBps);
      if (!fill) return null;
      // A private buy never asks for change: when it takes the last tokens it spends only what they cost.
      const spend = route === "private" ? units - fill.refund : units;
      return {
        out: fill.tokensOut,
        fee: fill.fee,
        spend,
        refund: route === "private" ? 0n : fill.refund,
        finishes: fill.completes,
        move: priceMove(curve, afterBuy(curve, fill)),
      };
    }
    const fill = quoteSell(curve, units, feeBps);
    return (
      fill && { out: fill.quoteOut, fee: fill.fee, spend: units, refund: 0n, finishes: false, move: priceMove(curve, afterSell(curve, units, fill)) }
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [units, side, route, feeBps, token.virtualQuote, token.virtualTokens, token.tokensLeft]);

  const trading = token.phase === "trading";
  const spending = preview ? preview.spend : units;
  // A locked wallet does not answer for shielded balances; unknown is not the same as empty.
  const balanceKnown = route === "public" || shielded.ready;
  const overBalance = balanceKnown && spending !== null && address !== null && spending > available;
  // Ready's relayer is paid from shielded STRK, so a private order that uses all of it cannot go out.
  const shieldedStrk = shielded.get(STRK);
  const relayerShort =
    address !== null &&
    route === "private" &&
    shielded.ready &&
    !overBalance &&
    (side === "buy" && QUOTE_IS_STRK ? (spending ?? 0n) + RELAYER_FEE > shieldedStrk : shieldedStrk < RELAYER_FEE);
  // The launchpad refuses single orders above 5.5% of supply while the opening tax runs.
  const overEarlyCap = trading && inOpening && side === "buy" && !!preview && preview.out > MAX_EARLY_BUY;
  const canSubmit = trading && !!preview && !busy && !overBalance && !relayerShort && !overEarlyCap;
  const outUnit = side === "buy" ? `$${token.symbol}` : QUOTE_SYMBOL;
  const inUnit = side === "buy" ? QUOTE_SYMBOL : `$${token.symbol}`;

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
        let quoteIn = units;
        let fill = quoteBuy(fresh, quoteIn, fee);
        if (!fill) return;
        if (route === "private" && fill.completes) {
          // While the anti-snipe fee is still falling the exact cost of the last tokens
          // moves with every block, so the private route waits for it to settle.
          if (fee > (config?.feeBps ?? fee)) {
            setNotice(
              `This buy takes the last tokens on the curve. Privately that works once the anti-snipe fee is back to ${Number(baseFee) / 100}%, in about ${Math.max(1, Math.ceil(opensAt - Date.now() / 1000))}s. A public buy works now.`,
            );
            return;
          }
          quoteIn = units - fill.refund;
          fill = quoteBuy(fresh, quoteIn, fee);
          if (!fill || fill.refund !== 0n) {
            setNotice("The curve moved while this was being priced. Nothing was sent; try again.");
            return;
          }
        }
        const minOut = (fill.tokensOut * (BPS - slippage)) / BPS;
        const label = `Buy $${token.symbol}`;
        ok =
          route === "private"
            ? await submit(label, {
                kind: "private",
                actions: privateBuy({ token: token.address, quoteIn, minOut, recipient: address }),
              })
            : await submit(label, { kind: "public", calls: publicBuy(token.address, quoteIn, minOut) });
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
        void walletQuote.refresh();
        void walletToken.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  /** An amount typed for one side means nothing on the other: STRK in, tokens out. */
  function pickSide(next: "buy" | "sell") {
    if (next === side) return;
    setSide(next);
    setAmount("");
    setNotice(null);
  }

  /**
   * Everything spendable, cut to four decimals. With a STRK quote, the relayer's fee stays
   * in the pool and a little gas in the wallet.
   */
  function setMax() {
    const reserve = !QUOTE_IS_STRK ? 0n : route === "private" ? RELAYER_FEE : ONE;
    const total = route === "private" ? shielded.get(QUOTE) : walletQuote.balance;
    setAmount(fromQuote(total > reserve ? total - reserve : 0n, 4).replace(/,/g, ""));
  }

  /** A share of the tokens held. 100% stays exact so no dust is left behind. */
  function chipValue(pct: bigint) {
    const v = (available * pct) / 100n;
    setAmount(fromUnits(v, pct === 100n ? 18 : 4).replace(/,/g, ""));
  }

  return (
    <aside className="slip" aria-label="Order slip">
      {trading && (
      <div className="slip-tabs" role="group" aria-label="Side">
        <button aria-pressed={side === "buy"} onClick={() => pickSide("buy")}>
          Buy
        </button>
        <button aria-pressed={side === "sell"} onClick={() => pickSide("sell")}>
          Sell
        </button>
      </div>
      )}

      {!trading && <Graduation token={token} onSettled={onSettled} />}
      {trading && inOpening && (
        <p className="opening">
          <b>Anti-snipe fee {(Number(feeBps) / 100).toFixed(1)}%</b> falling to {Number(baseFee) / 100}% in{" "}
          {Math.max(0, Math.ceil(opensAt - now))}s. Right after launch, trades pay extra and one order can take at most 5.5% of supply.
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
              onChange={(e) => setAmount(amountInput(e.target.value))}
              disabled={!trading}
            />
            <span className="unit">{inUnit}</span>
          </div>
        </label>
        <div className="chips">
          {side === "buy"
            ? BUY_CHIPS.map((c) => (
                <button key={c} onClick={() => setAmount(c)} disabled={!trading}>
                  {c} {QUOTE_SYMBOL}
                </button>
              )).concat(
                <button key="max" onClick={setMax} disabled={!trading || !address}>
                  Max
                </button>,
              )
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
            <b>Private</b>
            <span>Paid from your shielded balance. Your wallet stays hidden.</span>
          </label>
          <label>
            <input type="radio" name="route" checked={route === "public"} onChange={() => setRoute("public")} />
            <b>Public</b>
            <span>A normal transaction from your wallet. Your address is visible.</span>
          </label>
        </div>
        <SlippagePicker floor={inOpening ? OPENING_SLIPPAGE_BPS : undefined} />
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
            <dd>{preview ? `${side === "buy" ? compact(preview.out) : quote(preview.out, 4)} ${outUnit}` : "—"}</dd>
          </div>
          <div title="0.7% of every trade goes to the token's creator, 0.3% to Hushcurve. Any anti-snipe fee above that goes to Hushcurve.">
            <dt>Fee</dt>
            <dd>{preview ? `${quote(preview.fee, 4)} ${QUOTE_SYMBOL} (${(Number(feeBps) / 100).toFixed(feeBps % 100n ? 1 : 0)}%)` : `${Number(feeBps) / 100}%`}</dd>
          </div>
          <div>
            <dt>Price impact</dt>
            <dd>{preview ? signedPercent(preview.move) : "—"}</dd>
          </div>
          <div>
            <dt>Min. received</dt>
            <dd>
              {preview
                ? `${side === "buy" ? compact((preview.out * (BPS - slippage)) / BPS) : quote((preview.out * (BPS - slippage)) / BPS, 4)} ${outUnit}`
                : "—"}
            </dd>
          </div>
          {preview && preview.finishes && route === "private" && (
            <div title="The rest of the amount you typed stays in your shielded balance.">
              <dt>Last tokens on the curve</dt>
              <dd>spends {quote(preview.spend, 4)} {QUOTE_SYMBOL}</dd>
            </div>
          )}
          {preview && preview.refund > 0n && (
            <div>
              <dt>Refund</dt>
              <dd>{quote(preview.refund, 4)} {QUOTE_SYMBOL}</dd>
            </div>
          )}
          {route === "private" && (
            <div title="Charged by the wallet's relayer from your shielded STRK, not by Hushcurve.">
              <dt>Relayer fee</dt>
              <dd>≈ 2 STRK, from shielded balance</dd>
            </div>
          )}
        </dl>

        <p className="disclosure">
          {route === "private"
            ? `Public: ${preview ? (side === "buy" ? `${quote(preview.spend)} ${QUOTE_SYMBOL} → ${compact(preview.out)} $${token.symbol}` : `${compact(units ?? 0n)} $${token.symbol} → ${quote(preview.out)} ${QUOTE_SYMBOL}`) : "amount and time"}. Hidden: your wallet.`
            : "Public: amount, time and your wallet address."}
        </p>

        {overBalance && (
          <p className="warn">
            Not enough {route === "private" ? "shielded balance" : "balance in your wallet"}.
            {route === "private" && side === "buy" ? ` Shield some ${QUOTE_SYMBOL} first.` : ""}
          </p>
        )}
        {relayerShort && (
          <p className="warn">
            {side === "buy" && QUOTE_IS_STRK
              ? `Keep about 2 STRK shielded for the relayer fee${shieldedStrk > RELAYER_FEE ? `: buy at most ${strk(shieldedStrk - RELAYER_FEE)} STRK` : ""}.`
              : "The relayer fee (about 2 STRK) is paid from shielded STRK. Shield a little STRK first."}
          </p>
        )}

        {overEarlyCap && (
          <p className="warn">Until the anti-snipe fee is over, one order can buy at most 5.5% of supply (55M tokens).</p>
        )}
        {notice && <p className="warn">{notice}</p>}

        <button className="btn wide" onClick={send} disabled={address ? !canSubmit : false}>
          {!address ? "Connect wallet" : busy ? "Submitting…" : side === "buy" ? `Buy ${token.symbol}` : `Sell ${token.symbol}`}
        </button>

        </>
      )}

      {address && (
        <div className="holdings">
          <div>
            <span className="kicker">Shielded</span>
            <strong>{shielded.ready ? quote(shielded.get(QUOTE)) : "—"} {QUOTE_SYMBOL}</strong>
            {!QUOTE_IS_STRK && <strong>{shielded.ready ? strk(shieldedStrk) : "—"} STRK</strong>}
            <strong>{shielded.ready ? compact(shielded.get(token.address)) : "—"} ${token.symbol}</strong>
          </div>
          <div>
            <span className="kicker">Wallet</span>
            <strong>{quote(walletQuote.balance)} {QUOTE_SYMBOL}</strong>
            <strong>{compact(walletToken.balance)} ${token.symbol}</strong>
          </div>
        </div>
      )}
    </aside>
  );
}
