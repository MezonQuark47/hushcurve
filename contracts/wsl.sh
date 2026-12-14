#!/usr/bin/env bash
# Runs a Cairo toolchain command from Windows through WSL, e.g.
#   wsl.exe -d Ubuntu -- bash -l /mnt/c/Users/Administrator/Desktop/Hushcurve/contracts/wsl.sh scarb build
set -euo pipefail
export PATH="$HOME/.local/bin:$PATH"
cd "$(dirname "$(readlink -f "$0")")"
exec "$@"
