#!/usr/bin/env bash
# Wrapper: see tools/fuel-add.mjs --help-style usage in the README.
exec node "$(dirname "$(readlink -f "$0")")/fuel-add.mjs" "$@"
