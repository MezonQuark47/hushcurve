#!/usr/bin/env bash
# Puts a few public launches and trades on the Sepolia launchpad so the app has a tape to
# show, takes one curve all the way to an Ekubo pool, trades that pool through Ekubo's
# router, collects its fees, and has a creator claim their share. Run inside WSL after
# deploy-sepolia.sh.
set -euo pipefail
export PATH="$HOME/.local/bin:$PATH"
cd "$(dirname "$(readlink -f "$0")")/.."

ACCOUNT="${ACCOUNT:-hushcurve-deployer}"
field() { grep -o "\"$1\": *\"0x[0-9a-fA-F]*\"" deployments/sepolia.json | grep -o '0x[0-9a-fA-F]*'; }
PAD=$(field launchpad)
MIGRATOR=$(field migrator)
ME=$(field owner)
STRK="0x04718f5a0fc34cc1af16a1cdee98ffb20c31f5cd61d6ab07201858f4287c938d"
ROUTER="0x0045f933adf0607292468ad1c1dedaa74d5ad166392590e72676a34d01d7b763"
E18=000000000000000000

run() { sncast --account "$ACCOUNT" --wait invoke --network sepolia "$@" | grep -E "Transaction Hash|Error" || true; }
read_felt() { sncast call --network sepolia "$@" | grep -o '0x[0-9a-fA-F]*' | head -1; }
# Raw response felts of a view call, comma-separated.
raw_call() { sncast call --network sepolia --json "$@" | sed -n 's/.*"response_raw":\[\([^]]*\)\].*/\1/p' | tr -d '" '; }
norm() { echo "$1" | sed 's/^0x0*//' | tr 'A-F' 'a-f'; }

launch() {
  echo "launch $2"
  run --contract-address "$PAD" --function launch --arguments "\"$1\", \"$2\", \"\", $3, $4, 0"
}
buy() {
  echo "buy $1 for $2"
  run --contract-address "$PAD" --function buy --arguments "$1, $2, 0"
}
token_of() { read_felt --contract-address "$PAD" --function token_address --arguments "\"$1\", \"$2\", $3"; }

# An exact-input swap through Ekubo's router in one multicall: pay the router, swap,
# take the output, take back any unused input.
ekubo_swap() {
  local key="$1" token_in="$2" token_out="$3" amount="$4" lo hi quoted
  # Selling token0 pushes the price down, so the limit is the floor; the other way, the ceiling.
  if [ "$(norm "${key%%,*}")" = "$(norm "$token_in")" ]; then
    lo=18446748437148339061; hi=0
  else
    lo=147820330697885451836970967903133202728; hi=18446739710271796309
  fi
  quoted=$(echo "$key" | sed 's/[^,][^,]*/"&"/g')
  cat > /tmp/hushcurve-swap.toml <<TOML
[[call]]
call_type = "invoke"
contract_address = "$token_in"
function = "transfer"
inputs = ["$ROUTER", "$amount", "0x0"]

[[call]]
call_type = "invoke"
contract_address = "$ROUTER"
function = "swap"
inputs = [$quoted, "$lo", "$hi", "0x0", "$token_in", "$amount", "0x0"]

[[call]]
call_type = "invoke"
contract_address = "$ROUTER"
function = "clear_minimum"
inputs = ["$token_out", "0x0", "0x0"]

[[call]]
call_type = "invoke"
contract_address = "$ROUTER"
function = "clear"
inputs = ["$token_in"]
TOML
  sncast --account "$ACCOUNT" --wait multicall run --network sepolia --path /tmp/hushcurve-swap.toml \
    | grep -E "Transaction Hash|Error" || true
}

echo "approve STRK"
run --contract-address "$STRK" --function approve --arguments "$PAD, 1000$E18"

# Dev buys stay under 5% of supply (about 1.48 STRK at 30 STRK of virtual liquidity).
launch "Quiet Fox" "QFOX" 0x5101 "1400000000000000000"
launch "Night Owl" "OWL" 0x5102 "1$E18"
launch "Paper Moth" "MOTH" 0x5103 "500000000000000000"
launch "Low Tide" "TIDE" 0x5104 "1$E18"

QFOX=$(token_of "Quiet Fox" "QFOX" 0x5101)
OWL=$(token_of "Night Owl" "OWL" 0x5102)
TIDE=$(token_of "Low Tide" "TIDE" 0x5104)
echo "QFOX $QFOX"
echo "OWL  $OWL"
echo "TIDE $TIDE"

echo "waiting out the opening tax"
sleep 25

buy "$QFOX" "5$E18"
buy "$OWL" "2$E18"
buy "$QFOX" "8$E18"

echo "sell 20M QFOX"
run --contract-address "$QFOX" --function approve --arguments "$PAD, 20000000$E18"
run --contract-address "$PAD" --function sell --arguments "$QFOX, 20000000$E18, 0"
buy "$QFOX" "4$E18"

echo "QFOX's creator claims their share of the fees"
run --contract-address "$PAD" --function claim_creator_fees --arguments "$QFOX"

echo "sell out TIDE"
buy "$TIDE" "100$E18"
echo "graduate TIDE to Ekubo"
run --contract-address "$PAD" --function graduate --arguments "$TIDE"

KEY=$(raw_call --contract-address "$MIGRATOR" --function pool_key --calldata "$TIDE" "$STRK")
echo "TIDE pool key $KEY"
# The deployer also holds every TIDE it bought on the curve; only what the Ekubo buy
# returned is sold back, or the pool would take a dump the size of the curve.
BEFORE=$(raw_call --contract-address "$TIDE" --function balance_of --calldata "$ME")
echo "buy TIDE on Ekubo for 5 STRK"
ekubo_swap "$KEY" "$STRK" "$TIDE" "5$E18"
AFTER=$(raw_call --contract-address "$TIDE" --function balance_of --calldata "$ME")
HALF=$(python3 -c "print((int('${AFTER%%,*}', 16) - int('${BEFORE%%,*}', 16)) // 2)")
echo "sell half of it back on Ekubo"
ekubo_swap "$KEY" "$TIDE" "$STRK" "$HALF"

echo "collect the pool's fees: 70% of the STRK side to the creator, 30% to the treasury, token side burned"
run --contract-address "$MIGRATOR" --function collect_fees --arguments "$TIDE"
echo "graduation:"
sncast call --network sepolia --contract-address "$MIGRATOR" --function graduation --arguments "$TIDE"
