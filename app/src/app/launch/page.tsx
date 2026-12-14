"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Redacted } from "@/components/Redacted";
import { Sigil } from "@/components/Sigil";
import { usePrivateBalances, usePublicBalance } from "@/hooks/data";
import { privateLaunch, publicLaunch } from "@/lib/actions";
import { BPS, CURVE_SUPPLY, IS_DEPLOYED, STRK, VIRTUAL_TOKENS } from "@/lib/config";
import { quoteBuy } from "@/lib/curve";
import { randomSalt } from "@/lib/felt";
import { compact, percent, shortAddress, strk, toUnits } from "@/lib/format";
import { predictTokenAddress, readConfig, type OnChainConfig } from "@/lib/rpc";
import { submit } from "@/state/jobs";
import { useWallet } from "@/state/wallet";

export default function LaunchPage() {
  const router = useRouter();
  const { account, address, strk20, openPicker } = useWallet();
  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");
  const [image, setImage] = useState("");
  const [opening, setOpening] = useState("1");
  const [route, setRoute] = useState<"private" | "public">("private");
  const [salt, setSalt] = useState("0x1");
  const [predicted, setPredicted] = useState<string | null>(null);
  const [config, setConfig] = useState<OnChainConfig | null>(null);
  const [busy, setBusy] = useState(false);

  const shielded = usePrivateBalances([STRK]);
  const wallet = usePublicBalance(STRK);

  useEffect(() => setSalt(randomSalt()), []);
  useEffect(() => {
    if (IS_DEPLOYED) readConfig().then(setConfig).catch(() => {});
  }, []);
  useEffect(() => {
    if (strk20 === false) setRoute("public");
  }, [strk20]);

  const cleanName = name.trim();
  const cleanSymbol = symbol.trim().toUpperCase().replace(/^\$/, "");

  useEffect(() => {
    setPredicted(null);
    if (!IS_DEPLOYED || !cleanName || !cleanSymbol) return;
    const t = setTimeout(() => {
      predictTokenAddress(cleanName, cleanSymbol, salt).then(setPredicted).catch(() => {});
    }, 350);
    return () => clearTimeout(t);
  }, [cleanName, cleanSymbol, salt]);

  const quoteIn = toUnits(opening) ?? 0n;
  const fill = useMemo(() => {
    if (!config || quoteIn === 0n) return null;
    return quoteBuy(
      { virtualQuote: config.initialVirtualQuote, virtualTokens: VIRTUAL_TOKENS, realQuote: 0n, tokensLeft: CURVE_SUPPLY },
      quoteIn,
      config.feeBps,
    );
  }, [config, quoteIn]);

  const available = route === "private" ? shielded.get(STRK) : wallet.balance;
  const problems = [
    !cleanName && "Give it a name.",
    cleanName.length > 32 && "Names stop at 32 characters.",
    !cleanSymbol && "Give it a ticker.",
    cleanSymbol.length > 12 && "Tickers stop at 12 characters.",
    image && !/^(https:\/\/|ipfs:\/\/)/.test(image) && "Image links start with https:// or ipfs://.",
    route === "private" && quoteIn === 0n && "A private filing needs an opening buy. Your tokens land in a note only you can spend.",
    fill?.completes && "That opening buy would take the whole curve. Go smaller.",
    address && quoteIn > available && (route === "private" ? "Not enough STRK in the pool. Shield some in the Vault." : "Not enough STRK in your wallet."),
  ].filter(Boolean) as string[];

  async function file() {
    if (!account || !address) return openPicker();
    if (problems.length || !predicted) return;
    setBusy(true);
    const minOut = fill ? (fill.tokensOut * (BPS - 200n)) / BPS : 0n;
    const input = { name: cleanName, symbol: cleanSymbol, image: image.trim(), salt, quoteIn, minOut };
    const ok =
      route === "private"
        ? await submit(`File $${cleanSymbol}`, {
            kind: "private",
            actions: privateLaunch({ ...input, predicted, recipient: address }),
          })
        : await submit(`File $${cleanSymbol}`, { kind: "public", calls: publicLaunch(input) });
    setBusy(false);
    if (ok) router.push(`/t/${predicted}`);
  }

  return (
    <div className="filing">
      <div>
        <span className="kicker">Form HC-1 · Registration of a token</span>
        <h1>File a launch</h1>
        <p className="intro">
          Every token starts the same way: one billion supply, 800 million sold along the curve, 200 million held back for
          the DEX pool it graduates into. You choose the name, the face, and whether your own first buy carries your
          address.
        </p>

        <div className="form-grid">
          <label className="field">
            <span className="kicker">Name</span>
            <input className="input" value={name} maxLength={32} placeholder="Quiet Fox" onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="field">
            <span className="kicker">Ticker</span>
            <input className="input" value={symbol} maxLength={13} placeholder="QFOX" onChange={(e) => setSymbol(e.target.value)} />
          </label>
          <label className="field full">
            <span className="kicker">Image link (optional)</span>
            <input
              className="input"
              value={image}
              placeholder="https://… or ipfs://…  — leave empty for a generated seal"
              onChange={(e) => setImage(e.target.value)}
            />
          </label>
          <label className="field">
            <span className="kicker">Opening buy</span>
            <div className="amount-row">
              <input className="input big" inputMode="decimal" value={opening} onChange={(e) => setOpening(e.target.value)} />
              <span className="unit">STRK</span>
            </div>
          </label>
          <div className="field">
            <span className="kicker">Filed as</span>
            <div className="route" style={{ marginTop: 4 }}>
              <label>
                <input
                  type="radio"
                  name="route"
                  checked={route === "private"}
                  disabled={strk20 === false}
                  onChange={() => setRoute("private")}
                />
                <b>Withheld</b>
                <span>Launched from the pool. No creator address.</span>
              </label>
              <label>
                <input type="radio" name="route" checked={route === "public"} onChange={() => setRoute("public")} />
                <b>On the record</b>
                <span>Your wallet is listed as creator.</span>
              </label>
            </div>
          </div>
        </div>

        {problems.length > 0 && (cleanName || cleanSymbol) && <p className="warn" style={{ marginTop: 22 }}>{problems[0]}</p>}

        <div className="form-foot">
          <button className="btn" onClick={file} disabled={address ? busy || problems.length > 0 || !predicted || !IS_DEPLOYED : false}>
            {!address ? "Connect a wallet" : busy ? "Filing…" : "File it"}
          </button>
          <span className="muted" style={{ fontSize: 13 }}>
            {address
              ? `${route === "private" ? "Pool balance" : "Wallet balance"}: ${strk(available)} STRK`
              : "Ready on Sepolia, with some shielded STRK, files privately."}
          </span>
        </div>
      </div>

      <aside className="preview-card">
        <span className="kicker">As it will appear on the floor</span>
        <div className="token-cell" style={{ margin: "18px 0 6px" }}>
          <Sigil address={predicted ?? "0x5eed"} symbol={cleanSymbol || "?"} image={image.trim()} size={64} />
          <span>
            <span className="name">{cleanName || "Unnamed"}</span>
            <br />
            <span className="ticker">${cleanSymbol || "TICKER"}</span>
          </span>
        </div>
        <p className="mono muted" style={{ fontSize: 11, margin: "10px 0 0" }}>
          {predicted ? `Will live at ${shortAddress(predicted)}` : "Address appears once name and ticker are set."}
        </p>

        <dl className="receipt" style={{ marginTop: 18 }}>
          <div>
            <dt>Your opening buy gets</dt>
            <dd>{fill ? `${compact(fill.tokensOut)} ($${cleanSymbol || "…"})` : "—"}</dd>
          </div>
          <div>
            <dt>Share of supply</dt>
            <dd>{fill ? percent(Number((fill.tokensOut * 10_000n) / 10n ** 27n) / 10_000) : "—"}</dd>
          </div>
          <div>
            <dt>Creator on the record</dt>
            <dd>{route === "private" ? <Redacted chars={10} thin /> : address ? shortAddress(address) : "your wallet"}</dd>
          </div>
        </dl>

        <div className="reveals">
          <div>
            <h4>Public</h4>
            <ul>
              <li>Name, ticker, image</li>
              <li>Opening buy size</li>
              <li>Every later trade</li>
            </ul>
          </div>
          <div>
            <h4>Withheld</h4>
            <ul>
              <li>{route === "private" ? "Who filed it" : "Nothing, on this route"}</li>
              <li>{route === "private" ? "Where the creator's tokens sit" : "—"}</li>
              <li>{route === "private" ? "When the creator sells" : "—"}</li>
            </ul>
          </div>
        </div>
      </aside>
    </div>
  );
}
