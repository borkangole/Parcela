#!/usr/bin/env bash
# Puts a version live. GitHub runs this after every push to main:
#
#   ./deploy.sh <image> <version>
#   ./deploy.sh --rollback          back to the version before this one
#
# It backs up the database, updates the tables, then swaps the app. If the new version doesn't
# start, the old one is put back.
. "$(dirname "$(readlink -f "$0")")/common.sh"

# One at a time, even if two pushes land together.
exec 9> .deploy.lock
flock 9

if [ "${1:-}" = "--rollback" ]; then
  [ -s .release.previous ] || { echo "There's no earlier version to go back to."; exit 1; }
  cp .release .release.undone
  cp .release.previous .release
  mv .release.undone .release.previous
  # The tables stay as they are: migrations only add things, so the older app still runs.
  dc up -d --wait app
  echo "Back on $(sed -n 's/^TAG=//p' .release)."
  exit 0
fi

[ $# = 2 ] || { echo "Usage: ./deploy.sh <image> <version>   or   ./deploy.sh --rollback"; exit 1; }
cp .release .release.old
printf 'IMAGE=%s\nTAG=%s\n' "$1" "$2" > .release

VERSION="$2"
# Runs however this script ends, so any step that fails puts the old version back.
undo() {
  trap - EXIT
  set +e
  echo "Deploying $VERSION failed."
  dc logs --tail 40 app 2>/dev/null || true
  cp .release.old .release
  if [ -s .release ]; then
    echo "Putting the old version back."
    dc up -d --wait app && echo "The old version is running again."
  fi
  exit 1
}
trap undo EXIT

echo "Downloading $2"
dc pull -q app tools
dc up -d --wait db
if [ "$(dc exec -T db psql -U parcela -d parcela -tAc "select to_regclass('public.contracts') is not null")" = t ]; then
  ./backup.sh before-deploy
fi
echo "Updating the tables"
dc run --rm -T tools npx drizzle-kit migrate < /dev/null
echo "Starting the app"
dc up -d --wait app
dc up -d caddy

trap - EXIT
# Keep the version that was live, unless this is the same one again.
if [ -s .release.old ] && ! cmp -s .release.old .release; then cp .release.old .release.previous; fi
rm -f .release.old
# Old images fill the disk. Keep the live version and the one before it.
touch .release.previous
KEEP="$(cat .release .release.previous | sed -n 's/^TAG=//p')"
docker image ls --format '{{.Repository}}:{{.Tag}}' "$1" | while read -r image; do
  for tag in $KEEP; do case "$image" in *:app-"$tag" | *:tools-"$tag") continue 2 ;; esac; done
  docker image rm "$image" >/dev/null || true
done
docker image prune -f >/dev/null
# The 7 AM email. Set up here, so a server prepared before it existed gets it too. Runs every
# hour and goes ahead only at 7 in Manila, whatever time zone the server's clock keeps.
( crontab -l 2>/dev/null | grep -v "send-digest.sh"; echo "0 * * * * $PWD/send-digest.sh >> $PWD/backups/email.log 2>&1" ) | crontab - ||
  echo "Couldn't set the 7 AM email's schedule. The site itself is live."
echo "Live: $2 at https://$(setting SITE_ADDRESS)"
