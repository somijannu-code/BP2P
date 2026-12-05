# PHASE 56.4 — AUTHENTICATED UAT

**Status:** `BLOCKED` (`OWNER_INPUT_REQUIRED` — awaiting isolated Neon dev branch `DATABASE_URL` + isolated Upstash dev `REDIS_URL`)  
**Policy Compliance:** Embedded `PGlite` and in-memory Redis were **not** used as substitutes for live Redis-backed authenticated UAT.

---

## 1. Current State & Blockers

1. **Local Dev-Branch Stack:** While local standalone PostgreSQL 16.16 passed schema migrations and DR (`39/39` migrations, `standalone_postgresql`), end-to-end Redis-backed session/CSRF/MFA UAT requires a live isolated Redis instance (`REDIS_URL` is unset locally and `redis-server` is not installed).
2. **Public Staging Access (`129.225.77.49`):** Preserved from Phase 56.1/56.3 baseline — public Nginx/firewalld allowlist targets `223.181.106.144`, while Mac ISP IP `223.181.105.75` requires owner allowlist authorization (`OWNER_INPUT_REQUIRED`). Staging was not mutated in Phase 56.4.

## 2. Required Unblock Steps

1. Supply non-production Neon dev branch `DATABASE_URL` and Upstash dev `REDIS_URL` in local `.env.local`.
2. Execute authenticated login, MFA, CSRF, RBAC (`admin` vs `lender`/`borrower`), `/api/health`, `/api/ready`, Model A manual selection, and session revocation UAT against that isolated stack.
