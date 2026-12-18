# shellcheck shell=bash
# Shared by the other scripts here; not run by itself.
set -euo pipefail
# Always as the deploy user, even when you're logged in as root: otherwise files end up owned by
# root and the next deploy from GitHub can't replace them.
if [ "$(id -u)" = 0 ]; then exec sudo -u deploy -H -- "$(readlink -f "$0")" "$@"; fi
cd "$(dirname "$(readlink -f "$0")")"
[ -f .env ] || { echo "No .env here yet. Run setup.sh first."; exit 1; }
touch .release

# docker compose with this server's settings (.env) and the version that's live (.release).
dc() { docker compose --env-file .env --env-file .release -f compose.yml "$@"; }
# One setting from .env, or nothing.
setting() { sed -n "s/^$1=//p" .env | tail -1; }
