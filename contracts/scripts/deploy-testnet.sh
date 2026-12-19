#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
CONTRACTS_DIR="$(cd -- "$SCRIPT_DIR/.." && pwd)"
REPO_ROOT="$(cd -- "$CONTRACTS_DIR/.." && pwd)"

: "${CONTRACT_PACKAGE:?Set CONTRACT_PACKAGE to the Cargo package for a real deployable contract}"
: "${CONTRACT_WASM:?Set CONTRACT_WASM to that contract's wasm artifact path}"
: "${SOURCE_ACCOUNT:?Set SOURCE_ACCOUNT to a funded Stellar CLI identity configured for testnet}"

if [[ "$CONTRACT_PACKAGE" == "hello-world" ]]; then
  echo "Refusing to deploy the hello-world placeholder; add a real contract first." >&2
  exit 2
fi

if [[ "$CONTRACT_WASM" != /* ]]; then
  CONTRACT_WASM="$REPO_ROOT/$CONTRACT_WASM"
fi

command -v cargo >/dev/null || { echo "cargo is required." >&2; exit 127; }
command -v stellar >/dev/null || { echo "The Stellar CLI ('stellar') is required." >&2; exit 127; }

cargo build \
  --manifest-path "$CONTRACTS_DIR/Cargo.toml" \
  --package "$CONTRACT_PACKAGE" \
  --target wasm32-unknown-unknown \
  --release

if [[ ! -f "$CONTRACT_WASM" ]]; then
  echo "WASM artifact not found at: $CONTRACT_WASM" >&2
  echo "Set CONTRACT_WASM to the artifact produced by the build." >&2
  exit 1
fi

# Deliberately hard-code testnet: production deployments need a separate review.
stellar contract deploy \
  --wasm "$CONTRACT_WASM" \
  --source "$SOURCE_ACCOUNT" \
  --network testnet
