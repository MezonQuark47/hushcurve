#!/usr/bin/env bash
# Declares both classes and deploys the launchpad on Sepolia. Run inside WSL:
#   bash contracts/scripts/deploy-sepolia.sh
# Writes contracts/deployments/sepolia.json; `npm run sync-deployment` in app/ copies it over.
set -euo pipefail
export PATH="$HOME/.local/bin:$PATH"
cd "$(dirname "$(readlink -f "$0")")/.."

ACCOUNT="${ACCOUNT:-hushcurve-deployer}"
# Pass RPC=... to use a specific node; it must run a compiler that knows Sierra 1.10.
if [ -n "${RPC:-}" ]; then NET=(--url "$RPC"); else NET=(--network sepolia); fi
OWNER="${OWNER:-0x00ecda516ca395b2d1678828123de7a908bcd422526ce0173b75056ed21dc163}"
POOL="0x0254a6b2997ef52e9f830ce1f543f6b29768295e8d17e2267d672c552cfe0d91"
STRK="0x04718f5a0fc34cc1af16a1cdee98ffb20c31f5cd61d6ab07201858f4287c938d"
FEE_BPS="${FEE_BPS:-100}"
# 10 STRK of virtual liquidity: a curve completes after roughly 29 STRK of buys.
VIRTUAL_QUOTE="${VIRTUAL_QUOTE:-10000000000000000000}"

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

scarb build >/dev/null
TOKEN_CLASS=$(declare_class LaunchToken)
echo "LaunchToken class: $TOKEN_CLASS" >&2
PAD_CLASS=$(declare_class Launchpad)
echo "Launchpad class:   $PAD_CLASS" >&2

OUT=$(sncast --account "$ACCOUNT" --json --wait deploy "${NET[@]}" --class-hash "$PAD_CLASS" \
  --constructor-calldata "$OWNER" "$POOL" "$STRK" "$TOKEN_CLASS" "$FEE_BPS" "$VIRTUAL_QUOTE")
PAD=$(echo "$OUT" | field contract_address)
TX=$(echo "$OUT" | field transaction_hash)
echo "Launchpad:         $PAD" >&2

mkdir -p deployments
cat > deployments/sepolia.json <<JSON
{
  "network": "sepolia",
  "launchpad": "$PAD",
  "deployTx": "$TX",
  "launchpadClass": "$PAD_CLASS",
  "tokenClass": "$TOKEN_CLASS",
  "owner": "$OWNER",
  "pool": "$POOL",
  "quoteToken": "$STRK",
  "feeBps": $FEE_BPS,
  "initialVirtualQuote": "$VIRTUAL_QUOTE"
}
JSON
cat deployments/sepolia.json
