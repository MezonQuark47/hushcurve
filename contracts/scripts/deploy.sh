#!/usr/bin/env bash
# Declares the classes, deploys the launchpad, its Ekubo migrator and the private swap
# helper, and wires them together. Run inside WSL:
#   bash contracts/scripts/deploy.sh                      (Sepolia, STRK quote)
#   NETWORK=mainnet POOL=0x.. QUOTE=0x.. ... bash contracts/scripts/deploy.sh
# Writes contracts/deployments/$NETWORK.json; `npm run sync-deployment -- $NETWORK` in
# app/ copies it over.
set -euo pipefail
export PATH="$HOME/.local/bin:$PATH"
cd "$(dirname "$(readlink -f "$0")")/.."

NETWORK="${NETWORK:-sepolia}"
ACCOUNT="${ACCOUNT:-hushcurve-deployer}"
# Pass RPC=... to use a specific node; it must run a compiler that knows Sierra 1.10.
if [ -n "${RPC:-}" ]; then NET=(--url "$RPC"); else NET=(--network "$NETWORK"); fi

case "$NETWORK" in
  sepolia)
    OWNER="${OWNER:-0x00ecda516ca395b2d1678828123de7a908bcd422526ce0173b75056ed21dc163}"
    POOL="${POOL:-0x0254a6b2997ef52e9f830ce1f543f6b29768295e8d17e2267d672c552cfe0d91}"
    QUOTE="${QUOTE:-0x04718f5a0fc34cc1af16a1cdee98ffb20c31f5cd61d6ab07201858f4287c938d}"
    QUOTE_SYMBOL="${QUOTE_SYMBOL:-STRK}"
    QUOTE_NAME="${QUOTE_NAME:-Starknet Token}"
    QUOTE_DECIMALS="${QUOTE_DECIMALS:-18}"
    # 30 STRK of virtual liquidity: a curve sells out after roughly 85 STRK of buys. Fine
    # for a testnet where STRK comes from a faucet.
    VIRTUAL_QUOTE="${VIRTUAL_QUOTE:-30000000000000000000}"
    EKUBO_CORE="${EKUBO_CORE:-0x0444a09d96389aa7148f1aada508e30b71299ffe650d9c97fdaae38cb9a23384}"
    EKUBO_POSITIONS="${EKUBO_POSITIONS:-0x06a2aee84bb0ed5dded4384ddd0e40e9c1372b818668375ab8e3ec08807417e5}"
    EKUBO_ROUTER="${EKUBO_ROUTER:-0x0045f933adf0607292468ad1c1dedaa74d5ad166392590e72676a34d01d7b763}"
    # The swap helper also serves pools graduated by the earlier launchpads, which stay live.
    PREVIOUS_MIGRATORS="${PREVIOUS_MIGRATORS:-0x0541a600384b825aa8fa29a09444d7724b99e965d0c062ffd4256fb59511ea69 0x01df3691818a7315c3a2bcae889a7335a2a721a64356550d93c87adf6a254364}"
    ;;
  mainnet)
    # No defaults on mainnet: every address is checked by hand against its source
    # (STRK20 docs for the pool, Circle for USDC, ekubo.org for Ekubo) before it goes here.
    : "${OWNER:?set OWNER}" "${POOL:?set POOL, the STRK20 privacy pool}" "${QUOTE:?set QUOTE, e.g. native USDC}"
    : "${EKUBO_CORE:?set EKUBO_CORE}" "${EKUBO_POSITIONS:?set EKUBO_POSITIONS}" "${EKUBO_ROUTER:?set EKUBO_ROUTER}"
    QUOTE_SYMBOL="${QUOTE_SYMBOL:-USDC}"
    QUOTE_NAME="${QUOTE_NAME:-USD Coin}"
    QUOTE_DECIMALS="${QUOTE_DECIMALS:-6}"
    # pump.fun's 30 SOL, in dollars: 4,000 USDC of virtual liquidity. A curve then sells
    # out after about 11,300 USDC of buys and ends near a 54,800 USDC market cap.
    VIRTUAL_QUOTE="${VIRTUAL_QUOTE:-4000000000}"
    PREVIOUS_MIGRATORS="${PREVIOUS_MIGRATORS:-}"
    ;;
  *)
    echo "NETWORK must be sepolia or mainnet" >&2
    exit 1
    ;;
esac
TREASURY="${TREASURY:-$OWNER}"

FEE_BPS="${FEE_BPS:-100}"
# Opening tax: 99% right after launch, back to the base fee after 20 seconds.
SNIPE_WINDOW="${SNIPE_WINDOW:-20}"
SNIPE_START_BPS="${SNIPE_START_BPS:-9900}"
# Graduated pools: 1% fee (0.128 fixed point), 2% tick spacing.
POOL_FEE="3402823669209384634633746074317682114"
TICK_SPACING="19802"
# Matches CURVE_SUPPLY in src/curve.cairo; the app reads it from the deployment record.
CURVE_SUPPLY="793100000000000000000000000"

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

OUT=$(deploy "$PAD_CLASS" "$OWNER" "$POOL" "$QUOTE" "$TOKEN_CLASS" "$FEE_BPS" "$VIRTUAL_QUOTE" "$SNIPE_WINDOW" "$SNIPE_START_BPS")
PAD=$(echo "$OUT" | field contract_address)
TX=$(echo "$OUT" | field transaction_hash)
echo "Launchpad:           $PAD" >&2

OUT=$(deploy "$MIGRATOR_CLASS" "$PAD" "$EKUBO_CORE" "$EKUBO_POSITIONS" "$POOL_FEE" "$TICK_SPACING" "$TREASURY")
MIGRATOR=$(echo "$OUT" | field contract_address)
echo "EkuboMigrator:       $MIGRATOR" >&2

sncast --account "$ACCOUNT" --wait invoke "${NET[@]}" --contract-address "$PAD" \
  --function set_migrator --arguments "$MIGRATOR" | grep -E "Transaction Hash|Error" >&2

# Pool, router, then the migrators whose pools it serves (a Span: length first).
read -r -a MIGRATORS <<< "$PREVIOUS_MIGRATORS $MIGRATOR"
OUT=$(deploy "$SWAP_CLASS" "$POOL" "$EKUBO_ROUTER" "${#MIGRATORS[@]}" "${MIGRATORS[@]}")
SWAP=$(echo "$OUT" | field contract_address)
echo "PrivateSwap:         $SWAP" >&2

LAST_PREVIOUS="0x0"
for m in $PREVIOUS_MIGRATORS; do LAST_PREVIOUS="$m"; done

mkdir -p deployments
RECORD="deployments/$NETWORK.json"
# Keep the record of the launchpad this one replaces; its pools stay live.
if [ -f "$RECORD" ]; then cp "$RECORD" "deployments/$NETWORK-before-$(date -u +%Y%m%d%H%M).json"; fi
cat > "$RECORD" <<JSON
{
  "network": "$NETWORK",
  "launchpad": "$PAD",
  "migrator": "$MIGRATOR",
  "swapHelper": "$SWAP",
  "previousMigrator": "$LAST_PREVIOUS",
  "deployTx": "$TX",
  "launchpadClass": "$PAD_CLASS",
  "tokenClass": "$TOKEN_CLASS",
  "migratorClass": "$MIGRATOR_CLASS",
  "swapHelperClass": "$SWAP_CLASS",
  "owner": "$OWNER",
  "treasury": "$TREASURY",
  "pool": "$POOL",
  "quoteToken": "$QUOTE",
  "quoteSymbol": "$QUOTE_SYMBOL",
  "quoteName": "$QUOTE_NAME",
  "quoteDecimals": $QUOTE_DECIMALS,
  "curveSupply": "$CURVE_SUPPLY",
  "ekuboCore": "$EKUBO_CORE",
  "ekuboPositions": "$EKUBO_POSITIONS",
  "ekuboRouter": "$EKUBO_ROUTER",
  "feeBps": $FEE_BPS,
  "initialVirtualQuote": "$VIRTUAL_QUOTE",
  "snipeWindow": $SNIPE_WINDOW,
  "snipeStartBps": $SNIPE_START_BPS
}
JSON
cat "$RECORD"
