#!/usr/bin/env bash
# Copies the whole database to backups/, and to Cloudflare R2 when it's set up in .env.
# Runs every night at 2:15 AM, and before every deploy. Run it yourself any time: ./backup.sh
. "$(dirname "$(readlink -f "$0")")/common.sh"
umask 077

NAME="parcela-$(date +%Y-%m-%d-%H%M%S)${1:+-$1}.dump"
# Says so however it fails. status.sh shows how long ago the last good one was.
failed() { rm -f "backups/$NAME.part"; echo "$(date "+%F %T") BACKUP FAILED"; }
trap 'failed' EXIT
dc exec -T db pg_dump -U parcela -Fc parcela > "backups/$NAME.part"
# A backup that can't be read is no backup: check it opens and holds the contracts.
CONTENTS="$(dc exec -T db pg_restore --list < "backups/$NAME.part")"
[[ "$CONTENTS" == *"TABLE DATA public contracts"* ]]
mv "backups/$NAME.part" "backups/$NAME"
echo "$(date "+%F %T") Saved $NAME ($(du -h "backups/$NAME" | cut -f1))"

# Here: two weeks. On R2: 60 days.
find backups -name "parcela-*.dump" -mtime +14 -delete

if [ -n "$(setting R2_BUCKET)" ]; then
  export RCLONE_CONFIG_R2_TYPE=s3 RCLONE_CONFIG_R2_PROVIDER=Cloudflare RCLONE_CONFIG_R2_NO_CHECK_BUCKET=true
  export RCLONE_CONFIG_R2_ENDPOINT="$(setting R2_ENDPOINT)"
  export RCLONE_CONFIG_R2_ACCESS_KEY_ID="$(setting R2_ACCESS_KEY_ID)"
  export RCLONE_CONFIG_R2_SECRET_ACCESS_KEY="$(setting R2_SECRET_ACCESS_KEY)"
  rclone --config /dev/null copy "backups/$NAME" "R2:$(setting R2_BUCKET)/"
  rclone --config /dev/null delete --min-age 60d "R2:$(setting R2_BUCKET)/"
  echo "$(date "+%F %T") Copied to R2"
  date +%s > backups/.last-offsite
fi
date +%s > backups/.last-ok
trap - EXIT
