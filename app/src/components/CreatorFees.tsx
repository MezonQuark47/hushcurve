"use client";
import { useCallback, useEffect, useState } from "react";
import { privateClaim, publicClaim } from "@/lib/actions";
import { commitAt, downloadSeed, keyAt, readSeedFile, storedSeed, storeSeed } from "@/lib/creatorKey";
import { sameAddress } from "@/lib/felt";
import { QUOTE_SYMBOL } from "@/lib/config";
import { quote } from "@/lib/format";
import { readCreatorFees } from "@/lib/rpc";
import type { TokenRow } from "@/lib/types";
import { submit } from "@/state/jobs";
import { useWallet } from "@/state/wallet";

/**
 * What the token has earned its creator, and the claim button for whoever launched it:
 * the creator's address on a public launch, the holder of the creator key on a private one.
 */
export function CreatorFees({ token }: { token: TokenRow }) {
  const { account, address, strk20, openPicker } = useWallet();
  const [chain, setChain] = useState<{ owed: bigint; claims: number } | null>(null);
  const [seed, setSeed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => setSeed(storedSeed(token.address)), [token.address]);

  const load = useCallback(() => readCreatorFees(token.address).then(setChain).catch(() => {}), [token.address]);
  useEffect(() => {
    void load();
    const t = setInterval(load, 20_000);
    return () => clearInterval(t);
  }, [load]);

  const publicCreator = !token.privateLaunch && sameAddress(address ?? undefined, token.creator ?? undefined);
  const privateCreator = token.privateLaunch && seed !== null;
  const owed = chain?.owed ?? 0n;

  async function claim() {
    if (!account || !address) return openPicker();
    setNote(null);
    setBusy(true);
    try {
      const fresh = await readCreatorFees(token.address);
      if (fresh.owed === 0n) {
        setNote("Nothing to claim yet.");
        return;
      }
      const label = `Claim $${token.symbol} creator fees`;
      const ok =
        publicCreator
          ? await submit(label, { kind: "public", calls: publicClaim(token.address) })
          : await submit(label, {
              kind: "private",
              actions: privateClaim({
                token: token.address,
                key: keyAt(seed as string, fresh.claims),
                nextCommit: commitAt(seed as string, fresh.claims + 1),
                recipient: address,
              }),
            });
      if (ok) await load();
    } finally {
      setBusy(false);
    }
  }

  async function loadKey(file: File) {
    const found = await readSeedFile(file, token.address);
    if (!found) return setNote("That file is not the creator key for this token.");
    storeSeed(token.address, found);
    setSeed(found);
    setNote(null);
  }

  return (
    <section className="slip creator-fees" aria-label="Creator earnings">
      <span className="kicker">Creator earnings</span>
      <p className="muted" style={{ fontSize: 13, margin: "6px 0 12px" }}>
        0.7% of every trade, and of the graduated pool&apos;s fees, goes to whoever launched this token.
      </p>
      <dl className="receipt">
        <div>
          <dt>Earned so far</dt>
          <dd>{quote(BigInt(token.creatorEarned), 4)} {QUOTE_SYMBOL}</dd>
        </div>
        <div>
          <dt>Waiting to be claimed</dt>
          <dd>{chain ? `${quote(owed, 4)} ${QUOTE_SYMBOL}` : "…"}</dd>
        </div>
      </dl>

      {(publicCreator || privateCreator) && (
        <>
          <button
            className="btn wide"
            onClick={claim}
            disabled={busy || owed === 0n || (privateCreator && strk20 === false)}
            style={{ marginTop: 12 }}
          >
            {busy ? "Claiming…" : privateCreator ? "Claim into a shielded note" : "Claim to my wallet"}
          </button>
          {privateCreator && strk20 === false && <p className="warn">Private claims need a STRK20 wallet such as Ready.</p>}
          {privateCreator && (
            <p className="muted" style={{ fontSize: 12, margin: "8px 0 0" }}>
              The relayer takes about 2 STRK from your shielded balance for a private claim, so it pays to let fees add up.
            </p>
          )}
        </>
      )}

      {privateCreator && (
        <p className="disclosure">
          Your creator key lives in this browser only. Without it these fees can never be claimed.{" "}
          <button className="link" onClick={() => downloadSeed(token.address, token.symbol, seed as string)}>
            Download a copy
          </button>
        </p>
      )}

      {token.privateLaunch && !seed && (
        <label className="disclosure" style={{ display: "block", cursor: "pointer" }}>
          Launched this token from another browser? <span className="link">Load your creator key</span>
          <input
            type="file"
            accept="application/json"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void loadKey(file);
            }}
          />
        </label>
      )}

      {note && <p className="warn">{note}</p>}
    </section>
  );
}
