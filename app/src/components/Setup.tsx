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
export function Setup({ walletStrk, shieldedStrk, onRegistered }: { walletStrk: bigint; shieldedStrk: bigint; onRegistered: () => void }) {
  const { address, chainId, registered, wallet, openPicker, switchToSepolia, switching } = useWallet();
  const installed = useReadyInstalled();
  const onSepolia = !!address && !onWrongNetwork(chainId);
  const xverse = wallet ? /xverse/i.test(wallet.name) : false;

  const steps: Step[] = [
    {
      title: "Install Ready",
      body: "Ready (formerly Argent X) carries the STRK20 pool inside the wallet: it holds your notes, builds the proofs and never shows this page a viewing key.",
      done: installed || !!address,
      action: (
        <a className="btn small" href={READY_STORE_URL} target="_blank" rel="noreferrer">
          Get Ready X
        </a>
      ),
    },
    {
      title: "Connect it",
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
        : "Hushcurve runs on Starknet's test network. Ready asks before it switches.",
      done: onSepolia,
      action: xverse ? undefined : (
        <button className="btn small" onClick={switchToSepolia} disabled={!address || switching}>
          {switching ? "Check Ready…" : "Switch"}
        </button>
      ),
    },
    {
      title: "Get test STRK",
      body: "The Starknet faucet hands out Sepolia STRK once a day. It has no value; it pays for gas and for your first buys.",
      done: walletStrk > 0n || shieldedStrk > 0n,
      action: (
        <a className="btn small ghost" href={FAUCET_URL} target="_blank" rel="noreferrer">
          Open the faucet
        </a>
      ),
    },
    {
      title: "Register and shield",
      body: "One public transaction publishes your viewing key, then shielding moves STRK into the pool. From there, orders carry no wallet.",
      done: registered === true && shieldedStrk > 0n,
      action:
        registered === false ? (
          <button
            className="btn small"
            disabled={!onSepolia}
            onClick={async () => {
              if (await submit("Register with the pool", { kind: "private", actions: register })) onRegistered();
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

  const current = steps.findIndex((s) => !s.done);
  if (current === -1) return null;

  return (
    <section className="procedure" aria-label="Getting set up for private orders">
      <header>
        <span className="kicker">Before your first private order</span>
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
