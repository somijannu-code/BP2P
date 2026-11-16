# Integration Configuration & Environment Variable Reference

**Configuration Target:** `src/lib/safety/execution-gate.ts`, `src/lib/fineract/client.ts`, `src/lib/escrow/sandbox-provider.ts`  

---

## 1. Environment Variables Specification

The platform integration layer is configured via the following environment variables. In Phase 5, all variables are configured with fail-closed defaults ensuring zero live money movement:

```bash
# ==============================================================================
# Central Financial Execution Gate
# ==============================================================================
FINANCIAL_ENVIRONMENT=sandbox
LIVE_ESCROW_ENABLED=false
LIVE_DISBURSEMENT_ENABLED=false
LIVE_COLLECTIONS_ENABLED=false
LIVE_ESIGN_ENABLED=false
LIVE_FINERACT_POSTING_ENABLED=false
ALLOW_SYNTHETIC_FINANCIAL_DATA=true

# ==============================================================================
# Trustee Escrow Configuration (ICICI Trusteeship Services)
# ==============================================================================
ESCROW_TRUSTEE_NAME="ICICI Trusteeship Services Limited"
ESCROW_BANK_NAME="ICICI Bank Limited"
ESCROW_DISBURSEMENT_ACCOUNT="999000111222"
ESCROW_COLLECTION_ACCOUNT="999000333444"
ESCROW_IFSC_CODE="ICIC0000011"
ESCROW_API_URL="https://sandbox-escrow.lendenclub.internal/api/v1"
ESCROW_API_KEY="sandbox_escrow_api_key_2025"

# ==============================================================================
# Digital Loan Agreements & eSign (NeSL / Aadhaar OTP)
# ==============================================================================
ESIGN_PROVIDER="SANDBOX_NESL_AADHAAR"
ESIGN_API_URL="https://sandbox-esign.lendenclub.internal/api/v1"
ESIGN_CLIENT_ID="ldc_sandbox_nesl_client"
ESIGN_WEBHOOK_SECRET="sandbox_esign_secret_key_2025"

# ==============================================================================
# Repayment Collections & eNACH Mandates (NPCI)
# ==============================================================================
COLLECTION_GATEWAY="SANDBOX_NPCI_ENACH"
PAYMENT_WEBHOOK_SECRET="sandbox_payment_webhook_secret_2025"
COLLECTION_API_URL="https://sandbox-nach.lendenclub.internal/api/v1"

# ==============================================================================
# Apache Fineract Core Banking Engine
# ==============================================================================
FINERACT_API_URL="http://127.0.0.1:8080/fineract-provider/api/v1"
FINERACT_TENANT_ID="default"
FINERACT_USER="mifos"
FINERACT_PASSWORD="password"
FINERACT_TIMEOUT_MS=10000
```
