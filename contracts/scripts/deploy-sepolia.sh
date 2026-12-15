#!/usr/bin/env bash
# Declares the classes, deploys the launchpad, its Ekubo migrator and the private swap
# helper on Sepolia, and wires them together. Run inside WSL:
#   bash contracts/scripts/deploy-sepolia.sh
# Writes contracts/deployments/sepolia.json; `npm run sync-deployment` in app/ copies it over.
set -euo pipefail
export PATH="$HOME/.local/bin:$PATH"
cd "$(dirname "$(readlink -f "$0")")/.."

ACCOUNT="${ACCOUNT:-hushcurve-deployer}"
# Pass RPC=... to use a specific node; it must run a compiler that knows Sierra 1.10.
if [ -n "${RPC:-}" ]; then NET=(--url "$RPC"); else NET=(--network sepolia); fi
OWNER="${OWNER:-0x00ecda516ca395b2d1678828123de7a908bcd422526ce0173b75056ed21dc163}"
TREASURY="${TREASURY:-$OWNER}"
POOL="0x0254a6b2997ef52e9f830ce1f543f6b29768295e8d17e2267d672c552cfe0d91"
STRK="0x04718f5a0fc34cc1af16a1cdee98ffb20c31f5cd61d6ab07201858f4287c938d"
EKUBO_CORE="0x0444a09d96389aa7148f1aada508e30b71299ffe650d9c97fdaae38cb9a23384"
EKUBO_POSITIONS="0x06a2aee84bb0ed5dded4384ddd0e40e9c1372b818668375ab8e3ec08807417e5"
EKUBO_ROUTER="0x0045f933adf0607292468ad1c1dedaa74d5ad166392590e72676a34d01d7b763"
# The swap helper also serves pools graduated by the previous launchpad, which stay live.
PREVIOUS_MIGRATOR="${PREVIOUS_MIGRATOR:-0x0541a600384b825aa8fa29a09444d7724b99e965d0c062ffd4256fb59511ea69}"

FEE_BPS="${FEE_BPS:-100}"
# 30 STRK of virtual liquidity: a curve sells out after roughly 88 STRK of buys. Fine for
# a testnet where STRK comes from a faucet; mainnet needs a quote and size worth real money.
VIRTUAL_QUOTE="${VIRTUAL_QUOTE:-30000000000000000000}"
# Opening tax: 99% right after launch, back to the base fee after 20 seconds.
SNIPE_WINDOW="${SNIPE_WINDOW:-20}"
SNIPE_START_BPS="${SNIPE_START_BPS:-9900}"
# Graduated pools: 1% fee (0.128 fixed point), 2% tick spacing.
POOL_FEE="3402823669209384634633746074317682114"
TICK_SPACING="19802"

field() { grep -o "\"$1\": *\"0x[0-9a-fA-F]*\"" | head -1 | grep -o '0x[0-9a-fA-F]*'; }

declare_class() {
  local name="$1" out hash
  out=$(sncast --account "$ACCOUNT" --json --wait declare "${NET[@]}" --contract-name "$name" 2>&1 || true)
  hash=$(echo "$out" | field class_hash || true)
  if [ -z "$hash" ]; then
    if echo "$out" | grep -qi "already declared"; then
      hash=$(sncast --json utils class-hash --contract-name "$name" | field class_hash)
    else
      echo "$out" >&2
      exit 1
    fi
  fi
  echo "$hash"
}

deploy() {
  sncast --account "$ACCOUNT" --json --wait deploy "${NET[@]}" --class-hash "$1" --constructor-calldata "${@:2}"
}

scarb build >/dev/null
TOKEN_CLASS=$(declare_class LaunchToken)
echo "LaunchToken class:   $TOKEN_CLASS" >&2
PAD_CLASS=$(declare_class Launchpad)
echo "Launchpad class:     $PAD_CLASS" >&2
MIGRATOR_CLASS=$(declare_class EkuboMigrator)
echo "EkuboMigrator class: $MIGRATOR_CLASS" >&2
SWAP_CLASS=$(declare_class PrivateSwap)
echo "PrivateSwap class:   $SWAP_CLASS" >&2

OUT=$(deploy "$PAD_CLASS" "$OWNER" "$POOL" "$STRK" "$TOKEN_CLASS" "$FEE_BPS" "$VIRTUAL_QUOTE" "$SNIPE_WINDOW" "$SNIPE_START_BPS")
PAD=$(echo "$OUT" | field contract_address)
TX=$(echo "$OUT" | field transaction_hash)
echo "Launchpad:           $PAD" >&2

OUT=$(deploy "$MIGRATOR_CLASS" "$PAD" "$EKUBO_CORE" "$EKUBO_POSITIONS" "$POOL_FEE" "$TICK_SPACING" "$TREASURY")
MIGRATOR=$(echo "$OUT" | field contract_address)
echo "EkuboMigrator:       $MIGRATOR" >&2

sncast --account "$ACCOUNT" --wait invoke "${NET[@]}" --contract-address "$PAD" \
  --function set_migrator --arguments "$MIGRATOR" | grep -E "Transaction Hash|Error" >&2

# Pool, router, then the migrators whose pools it serves (a Span: length first).
OUT=$(deploy "$SWAP_CLASS" "$POOL" "$EKUBO_ROUTER" 2 "$PREVIOUS_MIGRATOR" "$MIGRATOR")
SWAP=$(echo "$OUT" | field contract_address)
echo "PrivateSwap:         $SWAP" >&2

mkdir -p deployments
cat > deployments/sepolia.json <<JSON
{
  "network": "sepolia",
  "launchpad": "$PAD",
  "migrator": "$MIGRATOR",
  "swapHelper": "$SWAP",
  "previousMigrator": "$PREVIOUS_MIGRATOR",
  "deployTx": "$TX",
  "launchpadClass": "$PAD_CLASS",
  "tokenClass": "$TOKEN_CLASS",
  "migratorClass": "$MIGRATOR_CLASS",
  "swapHelperClass": "$SWAP_CLASS",
  "owner": "$OWNER",
  "treasury": "$TREASURY",
  "pool": "$POOL",
  "quoteToken": "$STRK",
  "ekuboCore": "$EKUBO_CORE",
  "ekuboPositions": "$EKUBO_POSITIONS",
  "ekuboRouter": "$EKUBO_ROUTER",
  "feeBps": $FEE_BPS,
  "initialVirtualQuote": "$VIRTUAL_QUOTE",
  "snipeWindow": $SNIPE_WINDOW,
  "snipeStartBps": $SNIPE_START_BPS
}
JSON
cat deployments/sepolia.json
