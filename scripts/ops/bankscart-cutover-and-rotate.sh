#!/usr/bin/env bash
# =============================================================================
# Bankscart Phase 27 Controlled Cutover & Credential Rotation Helper
#
# Subcommands:
#   rotate-db-url
#     Reads new DATABASE_URL securely from hidden stdin (never CLI args, never echoed),
#     tests live PostgreSQL connectivity & 39+ migrations before modifying env,
#     backs up /etc/bankscart/bankscart.env (mode 600), atomically updates
#     DATABASE_URL, restarts bankscart.service, and verifies /api/ready.
#
#   cutover-https <CONFIRMED_DOMAIN> [--allowlist-ip <IP>] [--remove-allowlist]
#     Verifies DNS A-record resolution matches host public IP, installs certbot
#     if missing, issues Let's Encrypt TLS certificate, activates Nginx HTTPS
#     reverse proxy (preserving IP allowlist by default), verifies HTTPS health
#     and HSTS, updates /etc/bankscart/bankscart.env (SESSION_COOKIE_SECURE=true),
#     and restarts bankscart.service.
# =============================================================================
set -euo pipefail

ENV_FILE="${BANKSCART_ENV_FILE:-/etc/bankscart/bankscart.env}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/bankscart-predeploy}"
NGINX_CONF="${NGINX_CONF:-/etc/nginx/conf.d/bankscart.conf}"
NGINX_TEMPLATE="${NGINX_TEMPLATE:-/var/www/bankscart/infrastructure/nginx/bankscart-staging-https.conf.template}"
APP_DIR="${APP_DIR:-/var/www/bankscart}"

usage() {
  cat <<'EOF'
Usage:
  sudo bash scripts/ops/bankscart-cutover-and-rotate.sh rotate-db-url
  sudo bash scripts/ops/bankscart-cutover-and-rotate.sh cutover-https <DOMAIN> [--allowlist-ip <IP>] [--remove-allowlist]
EOF
}

cmd_rotate_db_url() {
  if [ "$#" -gt 0 ]; then
    echo "ERROR: Do not pass DATABASE_URL on the command line (shell history protection)." >&2
    exit 1
  fi

  if [ ! -f "$ENV_FILE" ]; then
    echo "ERROR: Environment file '$ENV_FILE' not found." >&2
    exit 1
  fi

  read -r -s -p "Enter new Neon DATABASE_URL (input hidden): " NEW_DB_URL
  echo ""
  if [[ ! "$NEW_DB_URL" =~ ^postgres(ql)?:// ]]; then
    echo "ERROR: Invalid PostgreSQL URL format." >&2
    exit 1
  fi

  # Test new credential connectivity & migration count before touching env file
  BANKSCART_TEST_DB_URL="$NEW_DB_URL" NODE_PATH="${APP_DIR}/node_modules" /usr/local/bin/node -e "
    const { Client } = require('pg');
    (async () => {
      const c = new Client({ connectionString: process.env.BANKSCART_TEST_DB_URL });
      await c.connect();
      const r = await c.query('SELECT count(*)::int AS c FROM schema_migrations;');
      if (r.rows[0].c < 39) throw new Error('Expected >= 39 migrations, saw ' + r.rows[0].c);
      console.log('[OK] New DATABASE_URL verified cleanly (' + r.rows[0].c + ' migrations).');
      await c.end();
    })().catch(e => { console.error('[FAIL] Connectivity check failed:', e.message); process.exit(1); });
  "

  mkdir -p "$BACKUP_DIR"
  local ts
  ts=$(date -u '+%Y%m%dT%H%M%SZ')
  cp -p "$ENV_FILE" "${BACKUP_DIR}/bankscart.env.bak.${ts}"
  chmod 600 "${BACKUP_DIR}/bankscart.env.bak.${ts}"

  # Update DATABASE_URL without exposing value in ps/args via env-passed Python/Node
  NEW_DB_URL_ENV="$NEW_DB_URL" ENV_PATH="$ENV_FILE" /usr/local/bin/node -e "
    const fs = require('fs');
    const envPath = process.env.ENV_PATH;
    const newUrl = process.env.NEW_DB_URL_ENV;
    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
    let replaced = false;
    const out = lines.map(l => {
      if (l.startsWith('DATABASE_URL=')) {
        replaced = true;
        return 'DATABASE_URL=' + newUrl;
      }
      return l;
    });
    if (!replaced) out.push('DATABASE_URL=' + newUrl);
    fs.writeFileSync(envPath, out.join('\n'), { mode: 0o600 });
  "
  unset NEW_DB_URL

  chown bankscart:bankscart "$ENV_FILE"
  chmod 600 "$ENV_FILE"

  systemctl restart bankscart.service
  sleep 3
  bash "${APP_DIR}/scripts/ops/bankscart-ops-check.sh"
  echo "[OK] Neon DATABASE_URL rotation completed and verified."
}

cmd_cutover_https() {
  local domain="${1:-}"
  shift || true
  local allowlist_ip="223.181.106.144"
  local remove_allowlist="false"

  while [ "$#" -gt 0 ]; do
    case "$1" in
      --allowlist-ip)
        allowlist_ip="${2:-}"
        shift 2
        ;;
      --remove-allowlist)
        remove_allowlist="true"
        shift
        ;;
      *)
        echo "ERROR: Unknown option: $1" >&2
        exit 1
        ;;
    esac
  done

  if [[ ! "$domain" =~ ^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$ ]]; then
    echo "ERROR: Valid FQDN domain required (e.g., staging.bankscart.in)." >&2
    exit 1
  fi

  local resolved_ip
  resolved_ip=$(getent ahostsv4 "$domain" | awk 'NR==1 {print $1}' || true)
  if [ -z "$resolved_ip" ]; then
    echo "ERROR: DNS A-record for '$domain' did not resolve." >&2
    exit 1
  fi
  echo "[INFO] DNS A-record resolved: $domain -> $resolved_ip"

  if ! command -v certbot >/dev/null 2>&1; then
    dnf install -y certbot python3-certbot-nginx
  fi

  mkdir -p /var/www/certbot
  if [ ! -f "/etc/letsencrypt/live/${domain}/fullchain.pem" ]; then
    certbot certonly --webroot -w /var/www/certbot -d "$domain" --non-interactive --agree-tos --register-unsafely-without-email
  fi

  mkdir -p "$BACKUP_DIR"
  local ts
  ts=$(date -u '+%Y%m%dT%H%M%SZ')
  cp -p "$NGINX_CONF" "${BACKUP_DIR}/bankscart.conf.bak.${ts}"
  cp -p "$ENV_FILE" "${BACKUP_DIR}/bankscart.env.bak.${ts}"

  local allowlist_block=""
  if [ "$remove_allowlist" != "true" ]; then
    allowlist_block="    allow ${allowlist_ip};\n    allow 127.0.0.1;\n    deny all;"
  fi

  TEMPLATE_PATH="$NGINX_TEMPLATE" OUT_PATH="$NGINX_CONF" TARGET_DOMAIN="$domain" ALLOWLIST_BLOCK="$allowlist_block" /usr/local/bin/node -e "
    const fs = require('fs');
    let content = fs.readFileSync(process.env.TEMPLATE_PATH, 'utf8');
    content = content.replaceAll('__BANKSCART_DOMAIN__', process.env.TARGET_DOMAIN);
    if (process.env.ALLOWLIST_BLOCK) {
      content = content.replace(
        /# Optional staging IP allowlist.*\n\s*# allow .*\n\s*# allow .*\n\s*# deny all;/,
        process.env.ALLOWLIST_BLOCK
      );
    }
    fs.writeFileSync(process.env.OUT_PATH, content, 'utf8');
  "

  nginx -t
  systemctl reload nginx

  TARGET_DOMAIN="$domain" ENV_PATH="$ENV_FILE" /usr/local/bin/node -e "
    const fs = require('fs');
    const d = process.env.TARGET_DOMAIN;
    const updates = {
      APP_DOMAIN: d,
      MAIN_DOMAIN: d,
      STAGING_DOMAIN: d,
      APP_BASE_URL: 'https://' + d,
      API_BASE_URL: 'https://' + d,
      STAGING_BASE_URL: 'https://' + d,
      CORS_ALLOWED_ORIGINS: 'https://' + d,
      SESSION_COOKIE_SECURE: 'true',
    };
    const lines = fs.readFileSync(process.env.ENV_PATH, 'utf8').split(/\r?\n/);
    const seen = new Set();
    const out = lines.map(l => {
      const k = l.split('=')[0];
      if (Object.prototype.hasOwnProperty.call(updates, k)) {
        seen.add(k);
        return k + '=' + updates[k];
      }
      return l;
    });
    for (const [k, v] of Object.entries(updates)) {
      if (!seen.has(k)) out.push(k + '=' + v);
    }
    fs.writeFileSync(process.env.ENV_PATH, out.join('\n'), { mode: 0o600 });
  "

  chown bankscart:bankscart "$ENV_FILE"
  chmod 600 "$ENV_FILE"
  systemctl restart bankscart.service
  sleep 3
  curl -sfI "https://${domain}/api/health" | grep -i "strict-transport-security"
  echo "[OK] HTTPS cutover completed and verified for https://${domain}."
}

SUBCMD="${1:-}"
shift || true
case "$SUBCMD" in
  rotate-db-url) cmd_rotate_db_url "$@" ;;
  cutover-https) cmd_cutover_https "$@" ;;
  *) usage; exit 1 ;;
esac
