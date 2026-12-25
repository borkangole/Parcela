#!/usr/bin/env bash
# Restarts the app with the settings in .env, after you change them (e.g. the email keys).
. "$(dirname "$(readlink -f "$0")")/common.sh"
dc up -d --wait app
echo "Restarted with the new settings."
