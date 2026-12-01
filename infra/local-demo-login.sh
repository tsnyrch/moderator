#!/bin/sh
set -eu

# This file is created only for an explicitly configured, localhost-only dashboard.
prefill=/run/talkwarden-local-demo-password.txt
rm -f "$prefill"
if [ -z "${PUBLIC_APP_URL:-}" ] && [ -n "${TALKWARDEN_LOCAL_DEMO_PASSWORD:-}" ]; then
  umask 022
  printf '%s' "$TALKWARDEN_LOCAL_DEMO_PASSWORD" > "$prefill"
fi
