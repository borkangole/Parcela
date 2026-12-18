#!/usr/bin/env bash
# Changes the address: ./set-domain.sh parcela.ph
# Point the domain to this server first (an A record), or the HTTPS certificate can't be made.
. "$(dirname "$(readlink -f "$0")")/common.sh"
[[ "${1:-}" =~ ^[a-z0-9.-]+\.[a-z]{2,}$ ]] || { echo "Usage: ./set-domain.sh parcela.ph   (no https://)"; exit 1; }
sed -i "s/^SITE_ADDRESS=.*/SITE_ADDRESS=$1/" .env
dc up -d --wait app
dc up -d caddy
echo "Now at https://$1. The first visit can take a minute while the certificate is made."
echo "Everyone has to log in again. Add the new address to the ArcGIS key too, for the Satellite map."
