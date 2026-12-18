#!/usr/bin/env bash
# Run once, after the first deploy: loads the subdivisions and lots, then makes the first Admin
# login. It never loads the demo data.
. "$(dirname "$(readlink -f "$0")")/common.sh"

echo "Loading the subdivisions and lots"
dc run --rm -T tools npm run --silent db:seed < /dev/null

echo
echo "The first Admin login"
read -r -p "Full name: " NAME
read -r -p "Email: " EMAIL
while :; do
  read -r -s -p "Password (12 characters or more): " PASSWORD; echo
  [ ${#PASSWORD} -ge 12 ] || { echo "Too short."; continue; }
  read -r -s -p "Same password again: " AGAIN; echo
  [ "$PASSWORD" = "$AGAIN" ] && break
  echo "They don't match. Try again."
done
dc run --rm -T tools npm run --silent create-admin -- "$NAME" "$EMAIL" "$PASSWORD" < /dev/null
echo "Log in at https://$(setting SITE_ADDRESS)"
