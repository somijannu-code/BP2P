# Bankscart Domain Cutover, HTTPS, Credential Rotation & Incident Recovery Runbook

**Environment:** `bankscart-staging-app-01` (OCI `ap-hyderabad-1`, Oracle Linux 9, Nginx + Next.js on `127.0.0.1:3000`, Neon PostgreSQL)  
**Current Staging Endpoint:** `http://129.225.77.49` *(EPHEMERAL IP, IP-allowlisted HTTP-only)*

---

## 1. OCI Reserved Public IP & Custom Domain Preparation

1. **Current Dependency:** `129.225.77.49` is an **ephemeral** OCI Public IP attached to `bankscart-staging-app-01`'s VNIC. Stop/terminate cycles or reassignments can release it.
2. **Owner Action — Allocate & Associate Reserved IP (Paid/Permanent Resource Decision):**
   - In OCI Console (`Networking -> IP Management -> Reserved Public IPs`, compartment `bankscart-staging`, region `ap-hyderabad-1`), reserve a static Public IP.
   - Attach the Reserved Public IP to `bankscart-staging-app-01` primary VNIC private IP (`10.0.0.247`), replacing the ephemeral IP only when ready to update DNS and `bankscart.env`.
3. **Owner Action — DNS Configuration:**
   - Create an `A` record for the confirmed domain (e.g., `staging.<confirmed-domain>`) pointing to the Reserved Public IP with a short initial TTL (`300s`).
   - Verify propagation externally (`dig +short <confirmed-domain> A`) before attempting certificate issuance.

---

## 2. HTTPS / Let's Encrypt Cutover & Renewal Procedure

> **Safety Rule:** Never enable `301` HTTP->HTTPS redirect or `SESSION_COOKIE_SECURE=true` until DNS resolves and a valid certificate is issued and verified.

1. **Install Certbot on Oracle Linux 9:**
   ```bash
   sudo dnf install -y certbot python3-certbot-nginx
   sudo mkdir -p /var/www/certbot
   ```
2. **Issue Certificate (Webroot or Nginx plugin after DNS is live):**
   ```bash
   sudo certbot certonly --webroot -w /var/www/certbot -d <CONFIRMED_DOMAIN> --email <OPS_EMAIL> --agree-tos --no-eff-email
   ```
3. **Activate Domain HTTPS Nginx Config:**
   - Copy `infrastructure/nginx/bankscart-staging-https.conf.template` to `/etc/nginx/conf.d/bankscart.conf`, replacing `__BANKSCART_DOMAIN__` with `<CONFIRMED_DOMAIN>`.
   - Keep the IP allowlist active until the owner explicitly authorizes wider staging access.
   - Validate and reload:
     ```bash
     sudo nginx -t && sudo systemctl reload nginx
     ```
4. **Enable Secure Cookies & Domain Origins (`/etc/bankscart/bankscart.env`, mode `600`, `bankscart:bankscart`):**
   - Update `APP_BASE_URL=https://<CONFIRMED_DOMAIN>`
   - Update `API_BASE_URL=https://<CONFIRMED_DOMAIN>`
   - Update `CORS_ALLOWED_ORIGINS=https://<CONFIRMED_DOMAIN>`
   - Update `STAGING_BASE_URL=https://<CONFIRMED_DOMAIN>`
   - Update `STAGING_DOMAIN=<CONFIRMED_DOMAIN>`
   - Set `SESSION_COOKIE_SECURE=true`
   - Restart service: `sudo systemctl restart bankscart.service`
5. **Automatic Renewal & Failure Recovery:**
   - Enable `certbot-renew.timer` (or systemd timer running `certbot renew --quiet --deploy-hook "systemctl reload nginx"`).
   - Verify dry-run: `sudo certbot renew --dry-run`.
   - If renewal fails: check `/var/log/letsencrypt/letsencrypt.log`, verify port `80` `/.well-known/acme-challenge/` is reachable without redirect loops, and verify DNS `A` record matches the VM's Reserved Public IP.

---

## 3. Credential & Neon Database Password Rotation Procedure

> **Rule:** Never print `DATABASE_URL`, `SESSION_SECRET`, `ENCRYPTION_MASTER_KEY`, or `DOCUMENT_VAULT_MASTER_KEY` to stdout or logs.

1. **Neon `neondb_owner` Password Rotation:**
   - Rotate password in Neon Console (`neondb` project -> Roles -> `neondb_owner` -> Reset password).
   - Back up `/etc/bankscart/bankscart.env` (`sudo cp -p /etc/bankscart/bankscart.env /var/backups/bankscart-predeploy/bankscart.env.bak.$(date +%Y%m%d%H%M)`).
   - Update only `DATABASE_URL=postgresql://...` in `/etc/bankscart/bankscart.env` (`chmod 600`, `chown bankscart:bankscart`).
   - Restart `bankscart.service`: `sudo systemctl restart bankscart.service`.
   - Verify `curl -s http://127.0.0.1:3000/api/ready` reports `database.status: UP` and `migrations: 39/39`.
2. **Zero-Downtime Session Secret Rotation:**
   - Copy current `SESSION_SECRET` to `SESSION_SECRET_PREVIOUS` in `/etc/bankscart/bankscart.env`.
   - Generate a new 64-hex-char `SESSION_SECRET` (`openssl rand -hex 32`) and update `SESSION_SECRET`.
   - Restart `bankscart.service`; existing sessions remain valid during the overlap window via `SessionManager.getVerificationSecrets()`. After TTL (`24h`), clear `SESSION_SECRET_PREVIOUS`.

---

## 4. Monitoring, Log Rotation, Backup Integrity & Incident Rollback

1. **Operational Health & Integrity Check:**
   - Run `sudo bash /var/www/bankscart/scripts/ops/bankscart-ops-check.sh` (verifies `bankscart.service`, `nginx`, `firewalld`, `127.0.0.1:3000` bind, `/api/health`, `/api/ready`, disk/RAM/swap thresholds, and latest backup archive integrity via `tar -tzf`).
2. **Log Rotation:**
   - `nginx` logs rotate via `/etc/logrotate.d/nginx`.
   - `bankscart.service` logs to `systemd-journald` (`journalctl -u bankscart.service`), bounded by `/etc/systemd/journald.conf` (`SystemMaxUse`).
3. **Rollback Procedure (Application Code / `.next`):**
   ```bash
   sudo systemctl stop bankscart.service
   sudo tar -xzf /var/backups/bankscart-predeploy/pre-phase25-09831201.tar.gz -C /var/www
   sudo chown -R bankscart:bankscart /var/www/bankscart
   sudo systemctl start bankscart.service
   ```
   *(Forward-only PostgreSQL migrations `038` and `039` are additive and non-destructive; never run `DROP` or `TRUNCATE` during rollback.)*
4. **Incident Response Quick Steps:**
   - **Service Down:** `sudo journalctl -u bankscart.service -n 100 --no-pager` (confirm no OOM kill in `dmesg -T | grep -i oom`), check `free -m`, restart `sudo systemctl restart bankscart.service`.
   - **SSH Penalty Lockout (`Not allowed at this time`):** OpenSSH `PerSourcePenalties` temporarily blocks rapid failed/aborted handshakes from a single source IP; wait 3–5 minutes without retrying, or access via OCI Serial Console if emergency recovery is required.
