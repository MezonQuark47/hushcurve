#!/usr/bin/env bash
# Kept for the commands in the README: the Sepolia preset of deploy.sh.
set -euo pipefail
NETWORK=sepolia exec bash "$(dirname "$(readlink -f "$0")")/deploy.sh" "$@"
