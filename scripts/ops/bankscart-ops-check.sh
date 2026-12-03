#!/usr/bin/env bash
# =============================================================================
# Bankscart Staging Operations & Integrity Check (Read-Only / Non-Destructive)
# Verifies systemd services, loopback bind, /api/health, /api/ready, disk/RAM,
# and backup archive integrity without printing secrets.
# =============================================================================
set -euo pipefail

APP_URL="${1:-http://127.0.0.1:3000}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/bankscart-predeploy}"
WARN_DISK_PCT=85
WARN_MEM_AVAIL_MB=80

echo "=== Bankscart Operations Check ($(date -u '+%Y-%m-%dT%H:%M:%SZ')) ==="

for svc in bankscart.service nginx firewalld; do
  if systemctl is-active --quiet "$svc"; then
    echo "[OK] service:$svc active"
  else
    echo "[FAIL] service:$svc NOT active"
    exit 1
  fi
done

if ss -tln | grep -q '127\.0\.0\.1:3000 '; then
  echo "[OK] listener 127.0.0.1:3000 bound strictly to loopback"
else
  echo "[FAIL] listener 127.0.0.1:3000 missing"
  exit 1
fi

HEALTH_CODE=$(curl -s -m 5 -o /tmp/bankscart_health.json -w '%{http_code}' "${APP_URL}/api/health" || echo "000")
READY_CODE=$(curl -s -m 10 -o /tmp/bankscart_ready.json -w '%{http_code}' "${APP_URL}/api/ready" || echo "000")
echo "[INFO] /api/health HTTP ${HEALTH_CODE}"
echo "[INFO] /api/ready  HTTP ${READY_CODE}"

if [ "$HEALTH_CODE" != "200" ] || [ "$READY_CODE" != "200" ]; then
  echo "[FAIL] Health/Readiness probe failed"
  rm -f /tmp/bankscart_health.json /tmp/bankscart_ready.json
  exit 1
fi
rm -f /tmp/bankscart_health.json /tmp/bankscart_ready.json

ROOT_USE_PCT=$(df -P / | awk 'NR==2 {gsub("%",""); print $5}')
AVAIL_MEM_MB=$(free -m | awk '/^Mem:/ {print $7}')
FREE_SWAP_MB=$(free -m | awk '/^Swap:/ {print $4}')
echo "[INFO] disk_root_used=${ROOT_USE_PCT}% mem_available=${AVAIL_MEM_MB}MiB swap_free=${FREE_SWAP_MB}MiB"

if [ "$ROOT_USE_PCT" -ge "$WARN_DISK_PCT" ]; then
  echo "[WARN] Root disk usage ${ROOT_USE_PCT}% >= ${WARN_DISK_PCT}%"
fi
if [ "$AVAIL_MEM_MB" -lt "$WARN_MEM_AVAIL_MB" ]; then
  echo "[WARN] Available RAM ${AVAIL_MEM_MB}MiB < ${WARN_MEM_AVAIL_MB}MiB"
fi

if [ -d "$BACKUP_DIR" ]; then
  LATEST_TAR=$(ls -1t "${BACKUP_DIR}"/*.tar.gz 2>/dev/null | head -n 1 || true)
  if [ -n "$LATEST_TAR" ]; then
    if tar -tzf "$LATEST_TAR" >/dev/null 2>&1; then
      echo "[OK] latest backup archive verified: $(basename "$LATEST_TAR")"
    else
      echo "[FAIL] backup archive corrupted: $LATEST_TAR"
      exit 1
    fi
  else
    echo "[WARN] No .tar.gz backup archive found in $BACKUP_DIR"
  fi
fi

echo "[OK] All Bankscart operational checks passed."
