#!/bin/sh
set -eu

uuid() {
  uuidgen | tr '[:upper:]' '[:lower:]'
}

export BROWSER_TEST_PROJECT_XY="$(uuid)"
export BROWSER_TEST_PROJECT_ABC="$(uuid)"
export BROWSER_TEST_CONTENT_ID="$(uuid)"
export BROWSER_TEST_EMAIL="fixture-${BROWSER_TEST_PROJECT_XY}@browser.test"
export BROWSER_TEST_PASSWORD="$(openssl rand -hex 24)"
export BROWSER_TEST_XY_NAME='Projekt XY'
export BROWSER_TEST_ABC_NAME='Projekt ABC'

browser_run() {
  service=$1
  command=$2
  shift 2
  set -- "$@" run --rm -T \
    -e BROWSER_TEST_EMAIL -e BROWSER_TEST_PASSWORD \
    -e BROWSER_TEST_PROJECT_XY -e BROWSER_TEST_PROJECT_ABC -e BROWSER_TEST_CONTENT_ID \
    -e BROWSER_TEST_XY_NAME -e BROWSER_TEST_ABC_NAME "$service"
  if [ -n "$command" ]; then
    set -- "$@" bun tests/browser-fixture.ts "$command"
  fi
  docker compose "$@"
}

browser_run checks create "$@"
if browser_run browser "" "$@"; then
  browser_run checks cleanup "$@"
else
  code=$?
  browser_run checks cleanup "$@" || true
  exit "$code"
fi
