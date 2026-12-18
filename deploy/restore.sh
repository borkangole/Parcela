#!/usr/bin/env bash
# Puts a backup back.
#
#   ./restore.sh --test backups/<file>   tries it in a spare database and counts what's inside.
#                                        The live data isn't touched. Do this every few months.
#   ./restore.sh backups/<file>          REPLACES the live data with the backup
. "$(dirname "$(readlink -f "$0")")/common.sh"

TEST=""
if [ "${1:-}" = "--test" ]; then TEST=1; shift; fi
FILE="${1:-}"
[ -f "$FILE" ] || { echo "Which backup? You have:"; ls -1t backups/*.dump 2>/dev/null || true; exit 1; }
sql() { dc exec -T db psql -v ON_ERROR_STOP=1 -U parcela -d "$1" -qtAc "$2" < /dev/null; }
count() {
  sql "$1" "select (select count(*) from contracts) || ' contracts, ' || (select count(*) from payments) || ' payments, ' || (select count(*) from buyers) || ' buyers'"
}

# Loaded into a spare database first either way, so a bad file can never damage the live one.
sql postgres "drop database if exists parcela_restore with (force)"
sql postgres "create database parcela_restore"
dc exec -T db pg_restore -U parcela -d parcela_restore --no-owner --exit-on-error < "$FILE"
echo "The backup has: $(count parcela_restore)"

if [ -n "$TEST" ]; then
  sql postgres "drop database parcela_restore with (force)"
  echo "The backup works. Nothing was changed."
  exit 0
fi

echo "The live data:  $(count parcela 2>/dev/null || echo "can't be read")"
read -r -p "Replace the live data with this backup? Type REPLACE: " ANSWER
[ "$ANSWER" = REPLACE ] || { sql postgres "drop database parcela_restore with (force)"; echo "Stopped. Nothing was changed."; exit 1; }
dc stop app
OLD="parcela_before_$(date +%Y%m%d%H%M%S)"
sql postgres "select pg_terminate_backend(pid) from pg_stat_activity where datname = 'parcela'" >/dev/null
sql postgres "alter database parcela rename to $OLD"
sql postgres "alter database parcela_restore rename to parcela"
# An older backup may be missing newer tables.
dc run --rm -T tools npx drizzle-kit migrate < /dev/null
dc up -d --wait app
echo "Restored. The data from before is kept in the database $OLD, in case you need it."
