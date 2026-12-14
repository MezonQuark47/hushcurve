"use client";
import { createContext, useContext, useEffect } from "react";
import { useFeed } from "@/hooks/data";
import type { Feed } from "@/lib/types";
import { lastWalletName, useWallet, type StarknetWallet } from "@/state/wallet";
import { createStore } from "@starknet-io/get-starknet-discovery";

type FeedContext = { feed: Feed | null; error: string | null; refresh: () => Promise<void> };

const Ctx = createContext<FeedContext>({ feed: null, error: null, refresh: async () => {} });

export function FeedProvider({ children }: { children: React.ReactNode }) {
  const { data, error, refresh } = useFeed();
  useSilentReconnect();
  return <Ctx.Provider value={{ feed: data, error, refresh }}>{children}</Ctx.Provider>;
}

export function useFeedContext() {
  return useContext(Ctx);
}

/** Picks the last used wallet back up without a popup, if it is still authorised. */
function useSilentReconnect() {
  useEffect(() => {
    const name = lastWalletName();
    if (!name) return;
    const store = createStore({ eip1193Adapters: [] });
    const attempt = () => {
      const wallet = store.getWallets().find((w) => w.name === name);
      if (!wallet || useWallet.getState().account) return false;
      void useWallet.getState().connect(wallet as unknown as StarknetWallet);
      return true;
    };
    if (attempt()) return;
    const unsubscribe = store.subscribe(() => {
      if (attempt()) unsubscribe();
    });
    const stop = setTimeout(unsubscribe, 4000);
    return () => {
      clearTimeout(stop);
      unsubscribe();
    };
  }, []);
}
