"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Feed, TokenDetail } from "@/lib/types";
import { useWallet } from "@/state/wallet";
import { balanceOf } from "@/lib/rpc";

function usePoll<T>(load: () => Promise<T>, everyMs: number, key: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loadRef = useRef(load);
  loadRef.current = load;

  const refresh = useCallback(async () => {
    try {
      setData(await loadRef.current());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      await refresh();
      if (alive) timer = setTimeout(tick, everyMs);
    };
    void tick();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [key, everyMs, refresh]);

  return { data, error, refresh };
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  const body = await res.json();
  if (!res.ok) throw new Error(body?.error ?? `Request failed (${res.status})`);
  return body as T;
}

export function useFeed() {
  return usePoll(() => getJson<Feed>("/api/feed"), 6000, "feed");
}

export function useTokenDetail(address: string) {
  return usePoll(() => getJson<TokenDetail>(`/api/token/${address}`), 5000, address);
}

/** Shielded balances, read through the wallet so the app never sees a viewing key. */
export function usePrivateBalances(tokens: string[]) {
  const account = useWallet((s) => s.account);
  const strk20 = useWallet((s) => s.strk20);
  const key = tokens.join(",");
  const { data, error, refresh } = usePoll(
    async () => {
      if (!account || !strk20 || tokens.length === 0) return new Map<string, bigint>();
      const entries = await account.strk20Balances(tokens);
      return new Map(entries.map((e) => [BigInt(e.token).toString(16), BigInt(e.balance)]));
    },
    15000,
    `${key}|${account?.address ?? ""}|${strk20}`,
  );
  const get = (token: string) => data?.get(BigInt(token).toString(16)) ?? 0n;
  return { get, ready: data !== null, error, refresh };
}

export function usePublicBalance(token: string | null) {
  const address = useWallet((s) => s.address);
  const { data, refresh } = usePoll(
    async () => (token && address ? balanceOf(token, address) : 0n),
    15000,
    `${token}|${address}`,
  );
  return { balance: data ?? 0n, refresh };
}
