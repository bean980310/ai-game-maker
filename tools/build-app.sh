#!/usr/bin/env bash
# Builds the macOS app bundle, selecting the best available signing identity.
# Pass --debug for an unoptimized build.
set -euo pipefail
cd "$(dirname "$0")/.."

args=(build --bundles app)
if [[ "${1:-}" == "--debug" ]]; then
  args=(build --debug --bundles app)
fi

identity="${APPLE_SIGNING_IDENTITY:-}"
if [[ -z "$identity" ]]; then
  if [[ "${1:-}" == "--debug" ]]; then
    identity="$(bash tools/signing-identity.sh development || true)"
  else
    identity="$(bash tools/signing-identity.sh distribution || true)"
  fi
fi

if [[ -z "$identity" ]]; then
  echo "warning: no valid code signing identity found; using ad-hoc signing (-)." >&2
  echo "         run 'pnpm signing:check' after installing a certificate." >&2
  identity="-"
fi

export APPLE_SIGNING_IDENTITY="$identity"
echo "codesign identity: $identity" >&2
PATH="$PWD/tools:$PATH" pnpm tauri "${args[@]}"
