"use client";
import { useEffect, useState } from "react";
import { register } from "@/lib/actions";
import { NETWORK_LABEL } from "@/lib/config";
import { discovery } from "@/state/discovery";
import { submit } from "@/state/jobs";
import { onWrongNetwork, useWallet } from "@/state/wallet";

export const READY_STORE_URL = "https://chromewebstore.google.com/detail/ready-x/dlcobpjiigpikoobohmabehhmhfoodbb";
export const FAUCET_URL = "https://faucet.starknet.io";

export const isReady = (name: string) => /ready|argent/i.test(name);

export function useReadyInstalled(): boolean {
  const [installed, setInstalled] = useState(false);
  useEffect(() => {
    const store = discovery();
    const check = () => setInstalled(store.getWallets().some((w) => isReady(w.name)));
    check();
    return store.subscribe(check);
  }, []);
  return installed;
}

type Step = { title: string; body: React.ReactNode; done: boolean; action?: React.ReactNode };

/** The path from nothing to a first private order, checked off as the user goes. */
/** `shieldedStrk` is null while the wallet has not answered, which is not the same as zero. */
export function Setup({ walletStrk, shieldedStrk, onRegistered }: { walletStrk: bigint; shieldedStrk: bigint | null; onRegistered: () => void }) {
  const { address, chainId, registered, wallet, openPicker, switchToSepolia, switching } = useWallet();
  const installed = useReadyInstalled();
  const onSepolia = !!address && !onWrongNetwork(chainId);
  const xverse = wallet ? /xverse/i.test(wallet.name) : false;

  const steps: Step[] = [
    {
      title: "Install Ready",
      body: "Ready (formerly Argent X) has the STRK20 privacy pool built in: it holds your shielded notes, generates the proofs and never shares your viewing key with this site.",
      done: installed || !!address,
      action: (
        <a className="btn small" href={READY_STORE_URL} target="_blank" rel="noreferrer">
          Get Ready X
        </a>
      ),
    },
    {
      title: "Connect your wallet",
      body: "Pick Ready from the list. Nothing is signed at this step.",
      done: !!address,
      action: (
        <button className="btn small" onClick={openPicker}>
          Connect
        </button>
      ),
    },
    {
      title: `Switch to ${NETWORK_LABEL}`,
      body: xverse
        ? "Xverse cannot be switched from a page. In the wallet: Settings → Network → Testnet, then reload."
        : "Hushcurve runs on Starknet Sepolia testnet. Ready asks before switching.",
      done: onSepolia,
      action: xverse ? undefined : (
        <button className="btn small" onClick={switchToSepolia} disabled={!address || switching}>
          {switching ? "Check Ready…" : "Switch"}
        </button>
      ),
    },
    {
      title: "Get test STRK",
      body: "Claim free Sepolia STRK from the Starknet faucet once a day. It has no value and covers gas and your first trades.",
      done: walletStrk > 0n || (shieldedStrk ?? 0n) > 0n,
      action: (
        <a className="btn small ghost" href={FAUCET_URL} target="_blank" rel="noreferrer">
          Open the faucet
        </a>
      ),
    },
    {
      title: "Register and shield",
      body: "Register your viewing key (one public transaction), then shield STRK into the privacy pool. After that, your trades don't reveal your wallet.",
      done: registered === true && (shieldedStrk ?? 0n) > 0n,
      action:
        registered === false ? (
          <button
            className="btn small"
            disabled={!onSepolia}
            onClick={async () => {
              if (await submit("Register with STRK20", { kind: "private", actions: register })) onRegistered();
            }}
          >
            Register
          </button>
        ) : (
          <span className="muted" style={{ fontSize: 12 }}>
            Use the Shield form
          </span>
        ),
    },
  ];

  // Connected and on the right network, but the wallet has not answered for its notes yet:
  // the last step would read as undone for someone who finished it long ago.
  if (onSepolia && shieldedStrk === null && registered !== false) return null;

  const current = steps.findIndex((s) => !s.done);
  if (current === -1) return null;

  return (
    <section className="procedure" aria-label="Set up private trading">
      <header>
        <span className="kicker">Set up private trading</span>
        <span className="kicker">
          {steps.filter((s) => s.done).length} of {steps.length} done
        </span>
      </header>
      <ol>
        {steps.map((s, i) => (
          <li key={s.title} className={s.done ? "done" : i === current ? "current" : ""}>
            <span className="n">{String(i + 1).padStart(2, "0")}</span>
            <div>
              <b>{s.title}</b>
              {i === current && <p>{s.body}</p>}
            </div>
            <div className="act">{s.done ? <span className="stamp done small">Done</span> : i === current ? s.action : null}</div>
          </li>
        ))}
      </ol>
    </section>
  );
}
