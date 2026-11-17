#!/usr/bin/env bash
set -euo pipefail

CHROME_BIN="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
EVIDENCE_DIR="docs/phase-10/evidence"
BASE_URL="http://127.0.0.1:3000"

mkdir -p "${EVIDENCE_DIR}"

echo "================================================================="
echo "PHASE 10 REAL BROWSER UAT SCREENSHOT CAPTURE"
echo "Target Base URL: ${BASE_URL}"
echo "Output Directory: ${EVIDENCE_DIR}"
echo "================================================================="

capture() {
  local filename="$1"
  local url_suffix="$2"
  local width="$3"
  local height="$4"
  local target_path="${EVIDENCE_DIR}/${filename}"

  echo -n "Capturing ${filename} (${width}x${height})... "
  "${CHROME_BIN}" \
    --headless \
    --disable-gpu \
    --hide-scrollbars \
    --window-size="${width},${height}" \
    --virtual-time-budget=2000 \
    --screenshot="${target_path}" \
    "${BASE_URL}/${url_suffix}" >/dev/null 2>&1
  
  if [ -f "${target_path}" ]; then
    local size
    size=$(ls -lh "${target_path}" | awk '{print $5}')
    echo "OK (${size})"
  else
    echo "FAILED"
    exit 1
  fi
}

# 1. Public Landing View (Desktop + Mobile)
capture "desktop-01-public-landing.png" "?role=PUBLIC&tab=public_overview" 1280 800
capture "mobile-01-public-landing.png" "?role=PUBLIC&tab=public_overview" 375 812

# 2. Borrower Dashboard & Journeys
capture "desktop-02-borrower-dashboard.png" "?role=BORROWER&tab=borrower_overview" 1280 800
capture "mobile-02-borrower-dashboard.png" "?role=BORROWER&tab=borrower_overview" 375 812
capture "desktop-03-borrower-loan-wizard.png" "?role=BORROWER&tab=apply_loan" 1280 800
capture "desktop-04-borrower-repayment.png" "?role=BORROWER&tab=repayments" 1280 800

# 3. Lender Dashboard & Manual Marketplace (Model A)
capture "desktop-05-lender-dashboard.png" "?role=LENDER&tab=dashboard" 1280 800
capture "mobile-05-lender-dashboard.png" "?role=LENDER&tab=dashboard" 375 812
capture "desktop-06-lender-marketplace.png" "?role=LENDER&tab=marketplace" 1280 800
capture "mobile-06-lender-marketplace.png" "?role=LENDER&tab=marketplace" 375 812
capture "desktop-07-lender-servicing.png" "?role=LENDER&tab=servicing" 1280 800

# 4. Admin Operations & Governance Workspaces
capture "desktop-08-admin-operations.png" "?role=ADMIN&tab=operations" 1280 800
capture "desktop-09-admin-origination.png" "?role=ADMIN&tab=origination" 1280 800
capture "desktop-10-admin-compliance.png" "?role=ADMIN&tab=compliance" 1280 800
capture "desktop-11-admin-servicing.png" "?role=ADMIN&tab=servicing_ops" 1280 800
capture "desktop-12-admin-integrations.png" "?role=ADMIN&tab=integrations" 1280 800

rm -f "${EVIDENCE_DIR}/test-landing.png"

echo "================================================================="
echo "ALL 16 BROWSER SCREENSHOTS CAPTURED SUCCESSFULLY"
echo "================================================================="
