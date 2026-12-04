#!/usr/bin/env bash
# =============================================================================
# Bankscart Scoped Run Command Helper (Installed root:root 0750 at
# /usr/local/sbin/bankscart-runcommand-deploy if owner enables Run Command ops)
# Accepts ONLY fixed operations and strictly validated parameters.
# Never prints /etc/bankscart/bankscart.env values or grants arbitrary shell.
# =============================================================================
set -euo pipefail
IFS=$'\n\t'
export PATH="/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

APP_DIR="/var/www/bankscart"
ENV_FILE="/etc/bankscart/bankscart.env"
BACKUP_DIR="/var/backups/bankscart-predeploy"
RELEASES_DIR="/var/www/bankscart-releases"
ROLLBACK_ARCHIVE="${BACKUP_DIR}/pre-phase46-3e9f608.tar.gz"
ROLLBACK_SHA256="6525cbcb4f192753fc1e0f3adc5d7e4705a9db5dc85cd3dd09d0c0c9e0e7c8cd"
TARGET_SHA="bc2e259ef40428626ca1799b6c0676624db522df"
TARGET_ARCHIVE="${RELEASES_DIR}/bankscart-bc2e259.tar.gz"

die() {
  echo "[ERROR] $*" >&2
  exit 1
}

validate_ipv4() {
  local ip="$1"
  [[ "$ip" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]] || die "Invalid IPv4: $ip"
  IFS='.' read -r o1 o2 o3 o4 <<<"$ip"
  for o in "$o1" "$o2" "$o3" "$o4"; do
    [ "$o" -le 255 ] || die "Invalid IPv4 octet: $ip"
  done
}

validate_sha() {
  local sha="$1"
  [[ "$sha" =~ ^[0-9a-f]{40}$ ]] || die "Invalid 40-char lowercase Git SHA"
}

verify_archive_safety() {
  local archive="$1"
  local require_provenance="${2:-yes}"
  local owner_uid mode
  owner_uid="$(stat -c '%u' "$archive" 2>/dev/null || stat -f '%u' "$archive")"
  [ "$owner_uid" = "0" ] || die "Archive must be owned by root (uid 0): $archive"
  mode="$(stat -c '%a' "$archive" 2>/dev/null || stat -f '%Lp' "$archive")"
  case "$mode" in
    *[2367]?|*[2367]) die "Archive must not be group/world writable (mode $mode): $archive" ;;
  esac

  if [ "$require_provenance" = "yes" ]; then
    local sha_file="${archive}.sha256"
    [ -f "$sha_file" ] || die "Missing provenance checksum file: $sha_file"
    local sha_owner
    sha_owner="$(stat -c '%u' "$sha_file" 2>/dev/null || stat -f '%u' "$sha_file")"
    [ "$sha_owner" = "0" ] || die "Checksum file must be owned by root: $sha_file"
    (cd "$(dirname "$archive")" && sha256sum -c "$(basename "$sha_file")" --status) || die "Archive checksum verification failed"
  fi

  local bad_entries
  if [ "$require_provenance" = "yes" ]; then
    bad_entries="$(tar -tvzf "$archive" | awk '
      !bad && $1 !~ /^[-d]/ { bad = "DISALLOWED_TYPE:" $0 }
      !bad {
        path = $NF
        if (path ~ /^\// || path ~ /(^|\/)\.\.(\/|$)/) { bad = "PATH_TRAVERSAL:" path }
        else if (path ~ /^(\.\/)?(etc\/|systemd\/)/) { bad = "PROTECTED_PATH:" path }
        else if (path ~ /^(\.\/)?\.env/ && path !~ /^(\.\/)?\.env(\.[a-z]+)?\.example$/) { bad = "PROTECTED_ENV:" path }
      }
      END { if (bad) print bad }
    ')"
  else
    bad_entries="$(tar -tzf "$archive" | awk '
      !bad && (/^\// || /(^|\/)\.\.(\/|$)/) { bad = "PATH_TRAVERSAL:" $0 }
      END { if (bad) print bad }
    ')"
  fi
  [ -z "$bad_entries" ] || die "Archive safety check failed: $bad_entries"
}

cmd_diag() {
  [ $# -eq 0 ] || die "diag takes no arguments"
  echo "=== SSH & FIREWALL ==="
  systemctl is-active sshd || true
  sshd -T | grep -iE "persource|maxstartups|maxauthtries|allowusers|port " || true
  fail2ban-client status sshd 2>/dev/null || echo "fail2ban_sshd=inactive"
  firewall-cmd --list-all 2>/dev/null || true
  tail -n 30 /var/log/secure 2>/dev/null || true
  echo "=== APP & BACKUP ==="
  echo "DEPLOYED_SHA=$(cat "${APP_DIR}/.deployed-sha" 2>/dev/null || echo MISSING)"
  ls -lh "${ROLLBACK_ARCHIVE}"
  sha256sum "${ROLLBACK_ARCHIVE}"
  tar -tzf "${ROLLBACK_ARCHIVE}" >/dev/null && echo "ROLLBACK_ARCHIVE_OK"
  systemctl is-active bankscart.service nginx || true
}

cmd_unban_ip() {
  [ $# -eq 1 ] || die "Usage: unban-ip <IPV4>"
  local ip="$1"
  validate_ipv4 "$ip"
  if command -v fail2ban-client >/dev/null 2>&1 && systemctl is-active --quiet fail2ban; then
    fail2ban-client set sshd unbanip "$ip" || true
  fi
  local dropin="/etc/ssh/sshd_config.d/99-bankscart-admin-exempt.conf"
  printf 'PerSourcePenaltyExemptList %s/32\n' "$ip" >"$dropin"
  chmod 0644 "$dropin"
  sshd -t
  systemctl reload sshd
  echo "[OK] Verified admin IP ${ip} unbanned/exempted and sshd reloaded."
}

cmd_deploy() {
  [ $# -eq 2 ] || die "Usage: deploy <40-hex-sha> <archive-tgz-path>"
  local sha="$1"
  local raw_tarball="$2"
  validate_sha "$sha"
  local base_name
  base_name="$(basename "$raw_tarball")"
  [[ "$base_name" =~ ^[a-zA-Z0-9._-]+\.(tar\.gz|tgz)$ ]] || die "Invalid archive filename"
  local tarball
  tarball="$(realpath -e "$raw_tarball" 2>/dev/null || true)"
  [ -f "$tarball" ] || die "Release archive not found: $raw_tarball"
  [[ "$tarball" == "${RELEASES_DIR}/"* || "$tarball" == "${BACKUP_DIR}/"* ]] || die "Archive path outside approved directories"
  [ -f "$ENV_FILE" ] || die "Protected env file missing: $ENV_FILE"
  [ -f "$ROLLBACK_ARCHIVE" ] || die "Rollback archive missing: $ROLLBACK_ARCHIVE"
  printf '%s  %s\n' "$ROLLBACK_SHA256" "$ROLLBACK_ARCHIVE" | sha256sum -c --status || die "Rollback archive SHA-256 mismatch"
  tar -tzf "$ROLLBACK_ARCHIVE" >/dev/null || die "Rollback archive integrity check failed"

  verify_archive_safety "$tarball" "yes"
  if command -v git >/dev/null 2>&1; then
    local arc_sha
    arc_sha="$({ gzip -dc "$tarball" || true; } | git get-tar-commit-id 2>/dev/null || true)"
    if [ -n "$arc_sha" ]; then
      [ "$arc_sha" = "$sha" ] || die "Archive Git SHA ($arc_sha) does not match target ($sha)"
    fi
  fi

  local ts pre_backup db_tmp
  ts="$(date -u '+%Y%m%dT%H%M%SZ')"
  pre_backup="${BACKUP_DIR}/pre-phase53-${ts}.tar.gz"
  tar --exclude=node_modules --exclude=.next/cache --exclude=.git -czf "$pre_backup" -C "$APP_DIR" .
  tar -tzf "$pre_backup" >/dev/null || die "Fresh backup verification failed"
  echo "[OK] Fresh backup created: $pre_backup"

  db_tmp="$(mktemp /tmp/bankscart-db-XXXXXX.db)"
  cp -a "${APP_DIR}/lendenclub_p2p.db" "$db_tmp"

  tar -xzf "$tarball" -C "$APP_DIR" --exclude='lendenclub_p2p.db' --exclude='.env*'
  cp -a "$db_tmp" "${APP_DIR}/lendenclub_p2p.db"
  rm -f "$db_tmp"

  cd "$APP_DIR"
  npm ci --ignore-scripts
  node -e "require('pg'); require('ioredis'); require('zod'); require('@electric-sql/pglite'); console.log('RUNTIME_DEPS_OK')"
  NODE_OPTIONS="--max-old-space-size=1024" NEXT_TELEMETRY_DISABLED=1 npm run build
  printf '%s\n' "$sha" >"${APP_DIR}/.deployed-sha"
  chown -R bankscart:bankscart "$APP_DIR"
  systemctl restart bankscart.service
  sleep 4
  "${APP_DIR}/scripts/ops/bankscart-ops-check.sh" "http://127.0.0.1:3000"
  local admin_code
  admin_code="$(curl -s -m 5 -o /dev/null -w '%{http_code}' "http://127.0.0.1:3000/api/v1/admin/analytics" || echo "000")"
  echo "[INFO] /api/v1/admin/analytics HTTP ${admin_code}"
  [ "$admin_code" = "401" ] || die "Expected HTTP 401 from unauthenticated /api/v1/admin/analytics, got ${admin_code}"
}

cmd_deploy_target() {
  [ $# -eq 0 ] || die "deploy-target takes no arguments"
  cmd_deploy "$TARGET_SHA" "$TARGET_ARCHIVE"
}

cmd_rollback() {
  [ $# -eq 0 ] || die "rollback takes no arguments"
  [ -f "$ROLLBACK_ARCHIVE" ] || die "Rollback archive missing"
  printf '%s  %s\n' "$ROLLBACK_SHA256" "$ROLLBACK_ARCHIVE" | sha256sum -c --status || die "Rollback archive SHA-256 mismatch"
  verify_archive_safety "$ROLLBACK_ARCHIVE" "no"
  tar -tzf "$ROLLBACK_ARCHIVE" >/dev/null || die "Rollback archive integrity check failed"
  local db_tmp
  db_tmp="$(mktemp /tmp/bankscart-db-XXXXXX.db)"
  cp -a "${APP_DIR}/lendenclub_p2p.db" "$db_tmp"
  tar -xzf "$ROLLBACK_ARCHIVE" -C "$APP_DIR" --exclude='lendenclub_p2p.db' --exclude='.env*'
  cp -a "$db_tmp" "${APP_DIR}/lendenclub_p2p.db"
  rm -f "$db_tmp"
  chown -R bankscart:bankscart "$APP_DIR"
  systemctl restart bankscart.service
  sleep 4
  "${APP_DIR}/scripts/ops/bankscart-ops-check.sh" "http://127.0.0.1:3000"
}

[ $# -ge 1 ] || die "Usage: $0 {diag|unban-ip <IPV4>|deploy <SHA> <TARBALL>|deploy-target|rollback}"
op="$1"
shift
case "$op" in
  diag) cmd_diag "$@" ;;
  unban-ip) cmd_unban_ip "$@" ;;
  deploy) cmd_deploy "$@" ;;
  deploy-target) cmd_deploy_target "$@" ;;
  rollback) cmd_rollback "$@" ;;
  *) die "Unsupported operation: $op" ;;
esac
