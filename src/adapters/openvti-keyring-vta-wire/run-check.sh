#!/bin/bash
# one-shot resolver check (resolver-check.jest.ts) against a live mediator; env: KW_WIRE_MEDIATOR_DID, KW_WIRE_OUT
umask 002
W=$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")/../../.." && pwd)
export KW_ROOT=${KW_ROOT:?set KW_ROOT to the openvti-keyring checkout} KW_JEST_CACHE=$W/run-tmp/jest-cache TMPDIR=$W/run-tmp
: > "$KW_WIRE_OUT"
cd "$KW_ROOT/packages/core" && timeout 900 nice -n 10 "$KW_ROOT/node_modules/.bin/jest" --config "$W/src/adapters/openvti-keyring-vta-wire/jest.config.cjs" --runInBand --watchman=false --forceExit --testPathPattern resolver-check
