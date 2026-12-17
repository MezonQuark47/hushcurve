"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Feed, TokenDetail } from "@/lib/types";
import { isNotRegistered, useWallet } from "@/state/wallet";
import { balanceOf } from "@/lib/rpc";

function usePoll<T>(load: () => Promise<T>, everyMs: number, key: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loadRef = useRef(load);
  loadRef.current = load;
  // Bumped whenever the key changes, so an answer still on its way for the old key is dropped.
  const generation = useRef(0);

  const refresh = useCallback(async () => {
    const asked = generation.current;
    try {
      const next = await loadRef.current();
      if (asked !== generation.current) return;
      setData(next);
      setError(null);
    } catch (err) {
      if (asked !== generation.current) return;
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    // Whatever was loaded for another wallet or token says nothing about this one.
    generation.current += 1;
    setData(null);
    setError(null);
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
  // The address comes from the URL, so it is checked before it becomes part of a request path.
  return usePoll(
    () =>
      /^0x[0-9a-fA-F]{1,64}$/.test(address)
        ? getJson<TokenDetail>(`/api/token/${address}`)
        : Promise.reject(new Error("That is not a token address.")),
    5000,
    address,
  );
}

/** Shielded balances, read through the wallet so the app never sees a viewing key. */
export function usePrivateBalances(tokens: string[]) {
  const account = useWallet((s) => s.account);
  const strk20 = useWallet((s) => s.strk20);
  const key = tokens.join(",");
  const { data, error, refresh } = usePoll(
    async () => {
      if (!account || tokens.length === 0) return new Map<string, bigint>();
      // The wallet has not said yet whether it speaks STRK20. Zero would only be a guess.
      if (strk20 === null) return null;
      if (!strk20) return new Map<string, bigint>();
      try {
        const entries = await account.strk20Balances(tokens);
        if (useWallet.getState().registered !== true) useWallet.setState({ registered: true });
        return new Map(entries.map((e) => [BigInt(e.token).toString(16), BigInt(e.balance)]));
      } catch (err) {
        // An account without a viewing key simply has nothing in the pool yet.
        if (isNotRegistered(err instanceof Error ? err.message : String(err))) {
          useWallet.setState({ registered: false });
          return new Map<string, bigint>();
        }
        throw err;
      }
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
  return { balance: data ?? 0n, ready: data !== null, refresh };
}
