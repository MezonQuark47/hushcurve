"use client";
import { create } from "zustand";
import { walletV6, type Call } from "starknet";
import type { Strk20Action } from "@/lib/actions";
import { provider } from "@/lib/rpc";
import { onWrongNetwork, useWallet } from "./wallet";

export type JobStatus = "signing" | "pending" | "done" | "failed";

export type Job = {
  id: number;
  label: string;
  private: boolean;
  status: JobStatus;
  hash?: string;
  error?: string;
};

type JobsState = {
  jobs: Job[];
  dismiss: (id: number) => void;
};

export const useJobs = create<JobsState>((set) => ({
  jobs: [],
  dismiss: (id) => set((s) => ({ jobs: s.jobs.filter((j) => j.id !== id) })),
}));

let nextId = 1;

function patch(id: number, update: Partial<Job>) {
  useJobs.setState((s) => ({ jobs: s.jobs.map((j) => (j.id === id ? { ...j, ...update } : j)) }));
}

type Payload = { kind: "public"; calls: Call[] } | { kind: "private"; actions: Strk20Action[] };

/**
 * Sends through the connected wallet and follows the transaction to a receipt.
 * Pool transactions verify a STARK proof on-chain, so the wait is longer than usual.
 */
export async function submit(label: string, payload: Payload): Promise<boolean> {
  const { account, wallet } = useWallet.getState();
  if (!account || !wallet) return false;

  const id = nextId++;
  // Never let a wallet sitting on mainnet sign one of these. Asked fresh every time:
  // not every wallet announces a network switch, so the stored value can be stale.
  let chainId: string | null = null;
  try {
    chainId = String(await walletV6.requestChainId(wallet));
    useWallet.setState({ chainId });
  } catch {
    // treated as the wrong network below
  }
  if (chainId === null || onWrongNetwork(chainId)) {
    useJobs.setState((s) => ({
      jobs: [
        ...s.jobs.slice(-3),
        {
          id,
          label,
          private: payload.kind === "private",
          status: "failed",
          error: chainId === null ? "Could not ask the wallet which network it is on. Nothing was sent." : "Your wallet is not on Sepolia. Nothing was sent.",
        },
      ],
    }));
    return false;
  }
  useJobs.setState((s) => ({
    jobs: [...s.jobs.slice(-3), { id, label, private: payload.kind === "private", status: "signing" }],
  }));

  try {
    const { transaction_hash } =
      payload.kind === "public"
        ? await account.execute(payload.calls)
        : await account.strk20InvokeTransaction(payload.actions);
    patch(id, { status: "pending", hash: transaction_hash });

    const receipt = await provider().waitForTransaction(transaction_hash, { retryInterval: 2500 });
    if (receipt.isSuccess()) {
      patch(id, { status: "done" });
      return true;
    }
    const reason = "revert_reason" in receipt.value ? String(receipt.value.revert_reason ?? "") : "";
    patch(id, { status: "failed", error: explain(reason) || "Reverted on-chain." });
  } catch (err) {
    patch(id, { status: "failed", error: explain(err instanceof Error ? err.message : String(err)) });
  }
  return false;
}

const REASONS: Record<string, string> = {
  SLIPPAGE: "Price moved past your limit. Try again.",
  NOT_TRADING: "This curve is no longer trading.",
  REFUND_NOTE_REQUIRED: "Someone bought first and this order now finishes the curve. Try again.",
  POOL_FUNDS_MISSING: "The pool did not release the funds for this order.",
  DEV_BUY_TOO_LARGE: "The opening buy is larger than the whole curve.",
  BAD_NAME: "Names run from 1 to 32 characters.",
  BAD_SYMBOL: "Tickers run from 1 to 12 characters.",
  BAD_IMAGE: "The image link is too long.",
  EXCEEDS_SOLD: "You cannot sell more than has been sold.",
  NOT_REGISTERED: "This account is not registered with the pool yet. See the Vault for how to register.",
  INVALID_REQUEST_PAYLOAD: "The wallet refused this request. If it was a registration, register from the wallet itself.",
};

function explain(message: string): string {
  for (const [code, text] of Object.entries(REASONS)) if (message.includes(code)) return text;
  if (/user (rejected|aborted)|rejected by user|cancel/i.test(message)) return "Declined in the wallet.";
  return message.length > 180 ? message.slice(0, 180) + "…" : message;
}
