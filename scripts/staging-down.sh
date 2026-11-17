#!/usr/bin/env bash
# ==============================================================================
# LenDenClub P2P Lending Platform — Staging Teardown Script
# Gracefully terminates the local Next.js staging server
# ==============================================================================

set -euo pipefail

PORT="${PORT:-3000}"

echo "================================================================="
echo "STOPPING LENDENCLUB STAGING ENVIRONMENT (PORT: ${PORT})"
echo "================================================================="

PIDS=$(lsof -ti ":${PORT}" || true)

if [ -z "${PIDS}" ]; then
  echo "No process found listening on port ${PORT}. Staging is already stopped."
else
  echo "Terminating process(es) on port ${PORT}: ${PIDS}"
  kill -15 ${PIDS} || true
  sleep 2
  
  # Check if still running
  REMAINING=$(lsof -ti ":${PORT}" || true)
  if [ -n "${REMAINING}" ]; then
    echo "Force killing remaining process(es): ${REMAINING}"
    kill -9 ${REMAINING} || true
  fi
  echo "Staging server on port ${PORT} stopped successfully."
fi

echo "================================================================="
echo "STAGING TEARDOWN COMPLETE"
echo "================================================================="
