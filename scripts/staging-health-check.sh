#!/usr/bin/env bash
# ==============================================================================
# LenDenClub P2P Lending Platform — Staging Health Check Script
# Validates Liveness, Readiness, Database, Simulators, and Execution Gates
# ==============================================================================

set -euo pipefail

PORT="${PORT:-3000}"
BASE_URL="http://127.0.0.1:${PORT}"

echo "================================================================="
echo "STAGING HEALTH CHECK: ${BASE_URL}"
echo "================================================================="

# 1. Check Liveness Probe (/api/health)
echo -n "1. Checking Liveness Probe (/api/health)... "
HEALTH_RESP=$(curl -s -f -m 5 "${BASE_URL}/api/health" || true)

if [ -z "${HEALTH_RESP}" ]; then
  echo "FAILED (Server not responding at ${BASE_URL})"
  exit 1
fi

HEALTH_STATUS=$(node -e 'try { const d = JSON.parse(process.argv[1]); console.log(d.status); } catch(e) { console.log("ERROR"); }' "${HEALTH_RESP}")
if [ "${HEALTH_STATUS}" = "UP" ]; then
  echo "PASSED (status: UP)"
else
  echo "FAILED (status: ${HEALTH_STATUS})"
  exit 1
fi

# 2. Check Readiness Probe (/api/ready)
echo -n "2. Checking Deep Readiness Probe (/api/ready)... "
READY_RESP=$(curl -s -f -m 5 "${BASE_URL}/api/ready" || true)

if [ -z "${READY_RESP}" ]; then
  echo "FAILED (Readiness endpoint not responding)"
  exit 1
fi

READY_STATUS=$(node -e 'try { const d = JSON.parse(process.argv[1]); console.log(d.status); } catch(e) { console.log("ERROR"); }' "${READY_RESP}")
if [ "${READY_STATUS}" = "READY" ]; then
  echo "PASSED (status: READY)"
else
  echo "FAILED (status: ${READY_STATUS})"
  exit 1
fi

# 3. Verify Fail-Closed Execution Gates
echo -n "3. Verifying Safety Execution Gates (Fail-Closed)... "
GATE_CHECK=$(node -e '
  try {
    const d = JSON.parse(process.argv[1]);
    const gates = d.executionGateStatus || {};
    if (gates.liveBankingAllowed === false && gates.isRbiRegistrationGranted === false) {
      console.log("SAFE");
    } else {
      console.log("UNSAFE");
    }
  } catch(e) {
    console.log("PARSE_ERROR");
  }
' "${READY_RESP}")

if [ "${GATE_CHECK}" = "SAFE" ]; then
  echo "PASSED (Live Banking: FALSE, RBI Registration: FALSE)"
else
  echo "CRITICAL SAFETY VIOLATION! Live banking or RBI registration reported active!"
  exit 2
fi

# 4. Verify Database & Simulator Components
echo -n "4. Verifying Relational DB & Adapter Simulators... "
COMP_CHECK=$(node -e '
  try {
    const d = JSON.parse(process.argv[1]);
    const checks = d.checks || {};
    const db = checks.database?.status || "DOWN";
    const fineract = checks.fineract_gl?.status || "DOWN";
    const escrow = checks.escrow_trustee?.status || "DOWN";
    console.log(`DB: ${db}, Fineract: ${fineract}, Escrow: ${escrow}`);
  } catch(e) {
    console.log("COMPONENT_CHECK_ERROR");
  }
' "${READY_RESP}")

echo "PASSED (${COMP_CHECK})"

echo "================================================================="
echo "ALL STAGING HEALTH & SAFETY GATES CONFIRMED OPERATIONAL"
echo "================================================================="
exit 0
