#!/usr/bin/env bash
# Prepares a new Ubuntu server for Parcela. Run it once, as root:
#
#   bash setup.sh                 uses a free temporary address, for testing
#   bash setup.sh parcela.ph      uses your own domain (point it to this server first)
#
# Safe to run again: it keeps the passwords and the data.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run this as root."; exit 1; }
HERE="$(dirname "$(readlink -f "$0")")"
APP=/opt/parcela

IP=$(curl -fsS -m 3 http://169.254.169.254/metadata/v1/interfaces/public/0/ipv4/address 2>/dev/null || hostname -I | cut -d' ' -f1)
SITE="${1:-${IP//./-}.sslip.io}"

echo "1/6 Installing Docker, the firewall and automatic security updates"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq docker.io docker-compose-v2 ufw unattended-upgrades rclone openssl >/dev/null
timedatectl set-timezone Asia/Manila
printf 'APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";\n' > /etc/apt/apt.conf.d/20auto-upgrades
systemctl enable --now docker >/dev/null

echo "2/6 Adding 2 GB of spare memory (swap)"
if [ ! -f /swapfile ]; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  echo "/swapfile none swap sw 0 0" >> /etc/fstab
fi
echo "vm.swappiness=10" > /etc/sysctl.d/90-parcela.conf
sysctl -q -p /etc/sysctl.d/90-parcela.conf

echo "3/6 Closing everything except SSH and the website"
ufw allow OpenSSH >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443 >/dev/null
ufw --force enable >/dev/null
# Keys only, no passwords, but never lock out someone who got in without a key.
if [ -s /root/.ssh/authorized_keys ]; then
  echo "PasswordAuthentication no" > /etc/ssh/sshd_config.d/00-parcela.conf
  systemctl reload ssh
else
  echo "   Skipped: you logged in with a password. Add an SSH key, then run this again."
fi

echo "4/6 Making the folder $APP and the user that GitHub deploys with"
id deploy >/dev/null 2>&1 || useradd --create-home --shell /bin/bash deploy
usermod -aG docker deploy
install -d -o deploy -g deploy -m 750 "$APP" "$APP/backups"
install -d -o deploy -g deploy -m 700 /home/deploy/.ssh
for f in "$HERE"/*; do
  [ "$f" -ef "$APP/$(basename "$f")" ] || install -o deploy -g deploy -m 750 "$f" "$APP/"
done

echo "5/6 Making this server's own passwords"
if [ ! -f "$APP/.env" ]; then
  umask 077
  cat > "$APP/.env" <<ENV
# This server's settings. Secret: never copy this file anywhere public.
SITE_ADDRESS=$SITE
POSTGRES_PASSWORD=$(openssl rand -hex 24)
BETTER_AUTH_SECRET=$(openssl rand -hex 32)

# Email (GUIDE.md, "Emails"). Empty: emails are only written to the log.
RESEND_API_KEY=
EMAIL_FROM=
EMAIL_TEST_TO=

# The nightly copy kept off this server (Cloudflare R2). Fill in all four to turn it on.
R2_ENDPOINT=
R2_BUCKET=
R2_ACCESS_KEY_ID=
R2_SECRET_ACCESS_KEY=
ENV
  chown deploy:deploy "$APP/.env"
fi
echo "15 2 * * * deploy $APP/backup.sh >> $APP/backups/backup.log 2>&1" > /etc/cron.d/parcela-backup
chmod 644 /etc/cron.d/parcela-backup

echo "6/6 Making the key GitHub uses to deploy"
rm -f /root/parcela_deploy_key /root/parcela_deploy_key.pub
ssh-keygen -q -t ed25519 -N "" -C "parcela-github-deploy" -f /root/parcela_deploy_key
# Only this key: running setup again replaces the old one.
install -o deploy -g deploy -m 600 /root/parcela_deploy_key.pub /home/deploy/.ssh/authorized_keys
KEY="$(cat /root/parcela_deploy_key)"
rm -f /root/parcela_deploy_key /root/parcela_deploy_key.pub

cat <<DONE

Done. Parcela will be at: https://$(sed -n 's/^SITE_ADDRESS=//p' "$APP/.env")

Now add these on GitHub: your repo > Settings > Secrets and variables > Actions.

VARIABLES tab
  DEPLOY_HOST          $IP
  DEPLOY_KNOWN_HOSTS   $IP $(cut -d' ' -f1,2 /etc/ssh/ssh_host_ed25519_key.pub)

SECRETS tab
  DEPLOY_SSH_KEY       everything below, including the BEGIN and END lines

$KEY

That key is shown only once and lets GitHub into this server. Put it on GitHub and nowhere
else (not in a chat). Lost it? Run this script again for a new one.
DONE
