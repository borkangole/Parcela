#!/usr/bin/env bash
# The 7 AM email to agents and the office. The server's clock runs it every hour; it goes ahead
# only at 7 AM Manila time. Run it yourself any time:
#
#   ./send-digest.sh --now     send today's emails now (each one still goes out only once a day)
#   ./send-digest.sh --dry     show them, send nothing
. "$(dirname "$(readlink -f "$0")")/common.sh"

case "${1:-}" in
  --now) ARGS="" ;;
  --dry) ARGS="--dry" ;;
  *) [ "$(TZ=Asia/Manila date +%H)" = 07 ] || exit 0; ARGS="" ;;
esac
echo "$(date "+%F %T")"
# shellcheck disable=SC2086 # ARGS is empty or one word
dc run --rm -T tools npm run --silent email:digest -- $ARGS < /dev/null
