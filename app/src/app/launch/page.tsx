"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Redacted } from "@/components/Redacted";
import { Sigil } from "@/components/Sigil";
import { usePrivateBalances, usePublicBalance } from "@/hooks/data";
import { privateLaunch, publicLaunch } from "@/lib/actions";
import { BPS, CURVE_SUPPLY, IS_DEPLOYED, RELAYER_FEE, STRK, VIRTUAL_TOKENS } from "@/lib/config";
import { quoteBuy } from "@/lib/curve";
import { randomSalt } from "@/lib/felt";
import { cidOf, MAX_IMAGE_BYTES } from "@/lib/images";
import { compact, percent, shortAddress, strk, toUnits } from "@/lib/format";
import { predictTokenAddress, readConfig, type OnChainConfig } from "@/lib/rpc";
import { byteLength, cleanLabel } from "@/lib/text";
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
  const [config, setConfig] = useState<OnChainConfig | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadNote, setUploadNote] = useState<string | null>(null);
  const [localPreview, setLocalPreview] = useState<string | null>(null);

  // Object URLs hold the file in memory until revoked.
  useEffect(() => {
    if (!localPreview) return;
    return () => URL.revokeObjectURL(localPreview);
  }, [localPreview]);

  async function upload(file: File) {
    setUploadNote(null);
    if (file.size > MAX_IMAGE_BYTES) return setUploadNote("Images stop at 1 MB.");
    setLocalPreview(URL.createObjectURL(file));
    setUploading(true);
    try {
      const body = new FormData();
      body.append("file", file);
      const res = await fetch("/api/upload", { method: "POST", body });
      const out = (await res.json()) as { uri?: string; error?: string };
      if (!res.ok || !out.uri) throw new Error(out.error ?? "Upload failed.");
      setImage(out.uri);
      setUploadNote("Pinned to IPFS. Viewers load it through Hushcurve, never from you.");
    } catch (err) {
      setLocalPreview(null);
      setImage("");
      setUploadNote(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploading(false);
    }
  }

  const shielded = usePrivateBalances([STRK]);
  const wallet = usePublicBalance(STRK);

  useEffect(() => setSalt(randomSalt()), []);
  useEffect(() => {
    if (IS_DEPLOYED) readConfig().then(setConfig).catch(() => {});
  }, []);
  useEffect(() => {
    if (strk20 === false) setRoute("public");
  }, [strk20]);

  // Invisible and direction-flipping characters never reach the chain, so a filing
  // cannot pose as another token on the board.
  const cleanName = cleanLabel(name);
  const cleanSymbol = cleanLabel(symbol).toUpperCase().replace(/^\$/, "");
  const predicted = useMemo(
    () => (IS_DEPLOYED && cleanName && cleanSymbol ? predictTokenAddress(cleanName, cleanSymbol, salt) : null),
    [cleanName, cleanSymbol, salt],
  );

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
    byteLength(cleanName) > 32 && "Names stop at 32 bytes. Letters like ç take two, emoji four.",
    !cleanSymbol && "Give it a ticker.",
    byteLength(cleanSymbol) > 12 && "Tickers stop at 12 bytes.",
    image && !cidOf(image) && "Images are IPFS only: upload one, or paste an ipfs:// link.",
    route === "private" && quoteIn === 0n && "A private launch needs a dev buy. Your tokens go into a shielded note only you can spend.",
    fill?.completes && "That dev buy would buy out the whole curve. Use a smaller amount.",
    address && quoteIn > available && (route === "private" ? "Not enough shielded STRK. Shield some on the Private balance page." : "Not enough STRK in your wallet."),
    address &&
      route === "private" &&
      shielded.ready &&
      quoteIn <= available &&
      quoteIn + RELAYER_FEE > available &&
      "Keep about 2 STRK shielded for the relayer fee, or make the dev buy smaller.",
  ].filter(Boolean) as string[];

  async function file() {
    if (!account || !address) return openPicker();
    if (problems.length || !predicted) return;
    setBusy(true);
    const minOut = fill ? (fill.tokensOut * (BPS - 200n)) / BPS : 0n;
    const input = { name: cleanName, symbol: cleanSymbol, image: image.trim(), salt, quoteIn, minOut };
    const ok =
      route === "private"
        ? await submit(`Launch $${cleanSymbol}`, {
            kind: "private",
            actions: privateLaunch({ ...input, predicted, recipient: address }),
          })
        : await submit(`Launch $${cleanSymbol}`, { kind: "public", calls: publicLaunch(input) });
    setBusy(false);
    if (ok) router.push(`/t/${predicted}?new=1`);
  }

  return (
    <div className="filing">
      <div>
        <span className="kicker">New token</span>
        <h1>Launch a token</h1>
        <p className="intro">
          Every token starts the same way: 1B supply, 800M sold on the bonding curve and 200M reserved for the Ekubo pool
          it graduates into. You pick the name, ticker and image, and whether your wallet shows up as the creator.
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
          <div className="field full">
            <span className="kicker">Image (optional)</span>
            <div className="upload-row">
              <label className={uploading ? "btn small ghost busy" : "btn small ghost"}>
                {uploading ? "Pinning…" : image ? "Replace image" : "Upload an image"}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/gif,image/webp"
                  hidden
                  disabled={uploading}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) void upload(file);
                  }}
                />
              </label>
              <input
                className="input"
                value={image}
                placeholder="or paste an ipfs:// link"
                onChange={(e) => {
                  setImage(e.target.value.trim());
                  setLocalPreview(null);
                }}
              />
            </div>
            {uploadNote && <p className="muted" style={{ fontSize: 12, margin: "8px 0 0" }}>{uploadNote}</p>}
          </div>
          <label className="field">
            <span className="kicker">Dev buy</span>
            <div className="amount-row">
              <input className="input big" inputMode="decimal" value={opening} onChange={(e) => setOpening(e.target.value)} />
              <span className="unit">STRK</span>
            </div>
          </label>
          <div className="field">
            <span className="kicker">Launch type</span>
            <div className="route" style={{ marginTop: 4 }}>
              <label>
                <input
                  type="radio"
                  name="route"
                  checked={route === "private"}
                  disabled={strk20 === false}
                  onChange={() => setRoute("private")}
                />
                <b>Private</b>
                <span>Launched from the privacy pool. No creator address on-chain.</span>
              </label>
              <label>
                <input type="radio" name="route" checked={route === "public"} onChange={() => setRoute("public")} />
                <b>Public</b>
                <span>Your wallet is shown as the creator.</span>
              </label>
            </div>
          </div>
        </div>

        {problems.length > 0 && (cleanName || cleanSymbol) && <p className="warn" style={{ marginTop: 22 }}>{problems[0]}</p>}

        <div className="form-foot">
          <button className="btn" onClick={file} disabled={address ? busy || problems.length > 0 || !predicted || !IS_DEPLOYED : false}>
            {!address ? "Connect wallet" : busy ? "Launching…" : "Launch token"}
          </button>
          <span className="muted" style={{ fontSize: 13 }}>
            {address
              ? `${route === "private" ? "Shielded balance" : "Wallet balance"}: ${strk(available)} STRK`
              : "Private launches need Ready on Sepolia with some shielded STRK."}
          </span>
        </div>
      </div>

      <aside className="preview-card">
        <span className="kicker">Preview</span>
        <div className="token-cell" style={{ margin: "18px 0 6px" }}>
          <Sigil
            address={predicted ?? "0x5eed"}
            symbol={cleanSymbol || "?"}
            image={image}
            preview={localPreview ?? undefined}
            size={64}
          />
          <span>
            <span className="name">{cleanName || "Unnamed"}</span>
            <br />
            <span className="ticker">${cleanSymbol || "TICKER"}</span>
          </span>
        </div>
        <p className="mono muted" style={{ fontSize: 11, margin: "10px 0 0" }}>
          {predicted ? `Token address ${shortAddress(predicted)}` : "The token address appears once name and ticker are set."}
        </p>

        <dl className="receipt" style={{ marginTop: 18 }}>
          <div>
            <dt>Dev buy gets</dt>
            <dd>{fill ? `${compact(fill.tokensOut)} ($${cleanSymbol || "…"})` : "—"}</dd>
          </div>
          <div>
            <dt>Share of supply</dt>
            <dd>{fill ? percent(Number((fill.tokensOut * 10_000n) / 10n ** 27n) / 10_000) : "—"}</dd>
          </div>
          <div>
            <dt>Creator</dt>
            <dd>{route === "private" ? <Redacted chars={10} thin /> : address ? shortAddress(address) : "your wallet"}</dd>
          </div>
        </dl>

        <div className="reveals">
          <div>
            <h4>Public</h4>
            <ul>
              <li>Name, ticker, image</li>
              <li>Dev buy size</li>
              <li>Every later trade</li>
            </ul>
          </div>
          <div style={{ gridColumn: "1 / -1" }}>
            <h4>Anti-snipe</h4>
            <p style={{ margin: 0, color: "var(--ink-2)" }}>
              Your dev buy pays the normal 1% fee. Everyone else pays 25% at launch, falling to 1% over the first minute.
            </p>
          </div>
          <div>
            <h4>Private</h4>
            <ul>
              <li>{route === "private" ? "Who launched it" : "Nothing on a public launch"}</li>
              <li>{route === "private" ? "Where the creator's tokens sit" : "—"}</li>
              <li>{route === "private" ? "When the creator sells" : "—"}</li>
            </ul>
          </div>
        </div>
      </aside>
    </div>
  );
}
