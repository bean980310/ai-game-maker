#!/usr/bin/env bash
# Lists or selects a macOS code-signing identity from the login keychain.
# Usage:
#   tools/signing-identity.sh status        # list valid identities
#   tools/signing-identity.sh distribution  # prefer Developer ID, then Apple Development
#   tools/signing-identity.sh development   # prefer Apple Development
#   tools/signing-identity.sh detect        # default: distribution
set -euo pipefail

mode="${1:-detect}"
identities="$(security find-identity -v -p codesigning 2>/dev/null || true)"

valid_count="$(printf '%s\n' "$identities" | grep -cE '^[[:space:]]*[0-9]+\)' || true)"

if [[ "$mode" == "status" ]]; then
  if [[ "$valid_count" -eq 0 ]]; then
    cat >&2 <<'MESSAGE'
No valid code signing identities found in the keychain.

Install one with:
  Xcode > Settings > Accounts > Manage Certificates
  > + Apple Development        (local/internal signed builds)
  > + Developer ID Application (public distribution + notarization)
MESSAGE
    exit 1
  fi
  printf '%s\n' "$identities"
  exit 0
fi

pick() {
  local prefix="$1"
  printf '%s\n' "$identities" \
    | sed -n 's/.*"\(.*\)"/\1/p' \
    | grep -F "$prefix" \
    | head -1 \
    || true
}

case "$mode" in
  development)
    identity="$(pick 'Apple Development:')"
    ;;
  distribution | detect | *)
    identity="$(pick 'Developer ID Application:')"
    if [[ -z "$identity" ]]; then
      identity="$(pick 'Apple Development:')"
    fi
    ;;
esac

if [[ -z "$identity" ]]; then
  # Last resort: any identity name.
  identity="$(printf '%s\n' "$identities" | sed -n 's/.*"\(.*\)"/\1/p' | head -1 || true)"
fi

if [[ -n "$identity" ]]; then
  printf '%s\n' "$identity"
fi
