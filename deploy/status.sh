#!/usr/bin/env bash
# Is everything all right? Run it once a month, or when something seems wrong.
. "$(dirname "$(readlink -f "$0")")/common.sh"
ago() { [ -f "$1" ] && echo "$(( ($(date +%s) - $(cat "$1")) / 3600 )) hours ago" || echo "never"; }
echo "Address:       https://$(setting SITE_ADDRESS)"
echo "Version:       $(sed -n 's/^TAG=//p' .release)"
echo "Last backup:   $(ago backups/.last-ok)"
echo "Copied to R2:  $(ago backups/.last-offsite)"
echo "Disk used:     $(df -h / | awk 'NR==2{print $5 " of " $2}')"
free -h | awk '/^Mem:/{print "Memory free:   " $7 " of " $2} /^Swap:/{print "Swap used:     " $3 " of " $2}'
[ -f /var/run/reboot-required ] && echo "Updates are waiting for a restart: run 'reboot' as root when nobody is working."
echo
dc ps --format 'table {{.Service}}\t{{.Status}}'
