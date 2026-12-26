#!/usr/bin/env bash
# Loads AAAC's existing buyers and their payments from the filled-in template (.xlsx).
# Run it once, before the office starts, on the subdivision that is still empty.
#
#   /opt/parcela/import-buyers.sh existing-buyers.xlsx          check only: lists what it would save
#   /opt/parcela/import-buyers.sh existing-buyers.xlsx --save   backs up, then saves it
#   add --buyers-only for buyers whose lot isn't known yet: buyer records only, no lot or map change
#
# Copy the file up first: scp existing-buyers.xlsx root@SERVER_IP:/opt/parcela/
FILE="${1:-}"
[ -n "$FILE" ] && [ -f "$FILE" ] || { echo "Usage: $0 FILE.xlsx [--save]"; exit 1; }
shift
# Before common.sh moves to this folder, so a path from where you are still works.
FILE="$(readlink -f "$FILE")"
set -- "$FILE" "$@"
. "$(dirname "$(readlink -f "$0")")/common.sh"
shift
case " $* " in *" --save "*) ./backup.sh before-import ;; esac
dc run --rm -T -v "$FILE:/tmp/import.${FILE##*.}:ro" tools npm run --silent import:buyers -- "/tmp/import.${FILE##*.}" "$@" < /dev/null
