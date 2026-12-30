#!/usr/bin/env bash
# Puts many lots on hold at once (agents can't pick them), or releases them. Check first, then --save:
#
#   /opt/parcela/hold-lots.sh --lots 1-39,62-68           lists what it would do
#   /opt/parcela/hold-lots.sh --lots 1-39,62-68 --save    backs up, then saves
#   /opt/parcela/hold-lots.sh --release --lots 62-68 --save    back on sale
# The reason shown on each lot: "Not for sale: not on AAA Realty's list of available lots".
. "$(dirname "$(readlink -f "$0")")/common.sh"

case " $* " in *" --save "*) ./backup.sh before-hold ;; esac
dc run --rm -T tools npm run --silent lots:hold -- "$@" < /dev/null
