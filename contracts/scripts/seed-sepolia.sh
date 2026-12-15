#!/usr/bin/env bash
# Puts a few public launches and trades on the Sepolia launchpad so the app has a tape
# to show, and takes one curve all the way to an Ekubo pool. Run inside WSL after
# deploy-sepolia.sh.
set -euo pipefail
export PATH="$HOME/.local/bin:$PATH"
cd "$(dirname "$(readlink -f "$0")")/.."

ACCOUNT="${ACCOUNT:-hushcurve-deployer}"
PAD=$(grep -o '"launchpad": *"0x[0-9a-fA-F]*"' deployments/sepolia.json | grep -o '0x[0-9a-fA-F]*')
MIGRATOR=$(grep -o '"migrator": *"0x[0-9a-fA-F]*"' deployments/sepolia.json | grep -o '0x[0-9a-fA-F]*')
STRK="0x04718f5a0fc34cc1af16a1cdee98ffb20c31f5cd61d6ab07201858f4287c938d"
E18=000000000000000000

run() { sncast --account "$ACCOUNT" --wait invoke --network sepolia "$@" | grep -E "Transaction Hash|Error" || true; }
read_felt() { sncast call --network sepolia "$@" | grep -o '0x[0-9a-fA-F]*' | head -1; }

launch() {
  echo "launch $2"
  run --contract-address "$PAD" --function launch --arguments "\"$1\", \"$2\", \"\", $3, $4, 0"
}
buy() {
  echo "buy $1 for $2"
  run --contract-address "$PAD" --function buy --arguments "$1, $2, 0"
}
token_of() { read_felt --contract-address "$PAD" --function token_address --arguments "\"$1\", \"$2\", $3"; }

echo "approve STRK"
run --contract-address "$STRK" --function approve --arguments "$PAD, 1000$E18"

launch "Quiet Fox" "QFOX" 0x5101 "3$E18"
launch "Night Owl" "OWL" 0x5102 "1$E18"
launch "Paper Moth" "MOTH" 0x5103 "500000000000000000"
launch "Low Tide" "TIDE" 0x5104 "2$E18"

QFOX=$(token_of "Quiet Fox" "QFOX" 0x5101)
OWL=$(token_of "Night Owl" "OWL" 0x5102)
TIDE=$(token_of "Low Tide" "TIDE" 0x5104)
echo "QFOX $QFOX"
echo "OWL  $OWL"
echo "TIDE $TIDE"

echo "waiting out the opening tax"
sleep 65

buy "$QFOX" "5$E18"
buy "$OWL" "2$E18"
buy "$QFOX" "8$E18"

echo "sell 20M QFOX"
run --contract-address "$QFOX" --function approve --arguments "$PAD, 20000000$E18"
run --contract-address "$PAD" --function sell --arguments "$QFOX, 20000000$E18, 0"
buy "$QFOX" "4$E18"

echo "sell out TIDE"
buy "$TIDE" "100$E18"
echo "graduate TIDE to Ekubo"
run --contract-address "$PAD" --function graduate --arguments "$TIDE"
echo "graduation:"
sncast call --network sepolia --contract-address "$MIGRATOR" --function graduation --arguments "$TIDE"
