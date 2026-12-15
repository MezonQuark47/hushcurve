#!/usr/bin/env bash
# What CI runs on the contracts, for running it locally first.
set -euo pipefail
export PATH="$HOME/.local/bin:$PATH"
cd "$(dirname "$(readlink -f "$0")")/.."
scarb fmt --check
scarb build
snforge test --skip test_ekubo_fork
