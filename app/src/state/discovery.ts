"use client";
import { createStore, type Store } from "@starknet-io/get-starknet-discovery";

// One discovery store for the whole app. Injected wallets (window.starknet_*) are only
// scanned when the store is created, and Xverse injects itself a little after page
// load, so the scan is repeated for the first few seconds and whenever the picker opens.
let store: (Store & { _refreshInjectedWallets?: () => void }) | null = null;

export function discovery() {
  if (!store) {
    store = createStore({ eip1193Adapters: [] });
    for (const delay of [250, 800, 2000, 4000]) setTimeout(rescanWallets, delay);
  }
  return store;
}

export function rescanWallets() {
  store?._refreshInjectedWallets?.();
}
