# Putting Parcela on its server

One small DigitalOcean server runs the app, the database and HTTPS. After the setup, every push to
`main` goes live by itself once the checks pass. Commands are for PowerShell, in the project folder.
Replace `SERVER_IP` with your server's address.

## Set up (once)

### 1. Make an SSH key
This is how your computer logs in to the server, instead of a password.
```
ssh-keygen -t ed25519
Get-Content $HOME\.ssh\id_ed25519.pub | Set-Clipboard
```
Press Enter at each question. The second line copies the **public** half, which is safe to share.
Already have a key? Skip the first line.

### 2. Create the server
On DigitalOcean: **Create > Droplets**.
- Region: **Singapore**
- Image: **Ubuntu 24.04 (LTS)**
- Type: **Basic**, **Regular**, **$6** (1 GB, 1 CPU, 25 GB)
- Backups: off (the database is copied every night instead)
- Authentication: **SSH Key > New SSH Key**, and paste
- Hostname: `parcela`

### 3. Prepare it
```
scp -r deploy root@SERVER_IP:/root/
ssh root@SERVER_IP bash /root/deploy/setup.sh
```
Type `yes` the first time. It takes a few minutes and ends with three values for GitHub.

### 4. Give GitHub the three values
Repo > **Settings > Secrets and variables > Actions**.
- **Variables** tab: `DEPLOY_HOST`, `DEPLOY_KNOWN_HOSTS`, and `NEXT_PUBLIC_ARCGIS_API_KEY` (from your `.env`)
- **Secrets** tab: `DEPLOY_SSH_KEY`

### 5. Push
Update the Vercel demo's database first if there's a new migration. Then push to `main` and watch the
**Actions** tab. The first time takes the longest.

### 6. Load the lots and make the first Admin
```
ssh -t root@SERVER_IP /opt/parcela/first-run.sh
```
Never run `db:demo` on this server.

### 7. Keep a copy of the database off the server
On Cloudflare: **R2 > Create bucket** named `parcela-backups` (leave it private). Then **Manage API
tokens > Create**, with **Object Read & Write** on that bucket only.
```
ssh -t root@SERVER_IP nano /opt/parcela/.env
```
Fill in the four `R2_` lines (no spaces or quotes), save with Ctrl+O, Enter, and leave with Ctrl+X.
Test it. It should say "Copied to R2":
```
ssh root@SERVER_IP /opt/parcela/backup.sh
```

### 8. Your own domain
At the company you bought it from, add an **A record**: name `@`, value `SERVER_IP`. Wait until
`nslookup yourdomain.com` shows the server's address, then:
```
ssh root@SERVER_IP /opt/parcela/set-domain.sh yourdomain.com
```
Add the new address to the ArcGIS key too, or the Satellite map won't load.

## Day to day

| To do | Command (after `ssh -t root@SERVER_IP`) |
|---|---|
| Check that all is well (monthly) | `/opt/parcela/status.sh` |
| Go back to the version before | `/opt/parcela/deploy.sh --rollback` |
| Back up now | `/opt/parcela/backup.sh` |
| See the backups | `ls /opt/parcela/backups` |
| Test that a backup works (every few months) | `/opt/parcela/restore.sh --test backups/FILE` |
| Put a backup back (replaces the live data) | `/opt/parcela/restore.sh backups/FILE` |
| See the app's messages | `docker logs --tail 100 parcela-app-1` |

- Security updates install by themselves. When `status.sh` says a restart is waiting, run `reboot` when nobody is working.
- If a new version doesn't start, the old one is put back and the Actions tab shows the error.
- **A migration can't be rolled back.** Only add tables and columns; remove old ones in a later version.

## Moving to a bigger server
Power off the Droplet, **Resize > CPU and RAM only**, and turn it on. Then in `/opt/parcela/.env` add
`APP_HEAP_MB=768` and `APP_MEMORY=1200m` (for 2 GB), and deploy again.

## If something goes wrong

| What you see | What to do |
|---|---|
| The page doesn't open | Check the Actions tab passed, then run `status.sh` |
| "Not secure" or a certificate error | Wait a few minutes. Still there: `docker logs --tail 50 parcela-caddy-1` |
| You can't log in after changing the address | Normal. Log in again at the new one |
| Actions: "Permission denied (publickey)" | Run `setup.sh` again and replace `DEPLOY_SSH_KEY` |
| Actions: "Host key verification failed" | `DEPLOY_HOST` or `DEPLOY_KNOWN_HOSTS` is wrong. Copy both again |
