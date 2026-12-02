#!/usr/bin/env bash
# Run the tests that do not need a compositor.
#
# The lib/ modules are staged into a temp directory so store.js's shell import
# can be pointed at tests/signals-shim.js — gjs cannot resolve resource:/// URIs
# outside gnome-shell.

set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
LIB="$ROOT/session-todo@local/lib"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

cp "$LIB/format.js" "$LIB/palette.js" "$LIB/css.js" "$LIB/plan.js" "$STAGE/"
cp "$ROOT/tests/signals-shim.js" "$STAGE/signals.js"
sed "s|resource:///org/gnome/shell/misc/signals.js|./signals.js|" \
    "$LIB/store.js" > "$STAGE/store.js"
cp "$ROOT/tests/store-test.js" "$STAGE/test.js"

cd "$STAGE"
exec gjs -m test.js
