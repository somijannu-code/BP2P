# PHASE 46 — STAGING REGRESSION RESULTS

**Staging Endpoint:** `http://129.225.77.49`  
**Pre-Phase-46 Staging Backup:** `/var/backups/bankscart-predeploy/pre-phase46-3e9f608.tar.gz` (`235M`, `tar -tzf` OK)

## 1. Staging Deployment & Regression Findings

1. **Initial Next.js 16.5.0 Staging Deployment (`987a1f6` / `b05ee6b`, `pid-107719`):**
   - `/api/health`: **HTTP 200** (`UP`)
   - `/api/ready`: **HTTP 500**
   - `/api/v1/admin/analytics` (unauthenticated): **HTTP 500**
   - **Root Cause:**
     1) Next 16's default Turbopack build emitted hashed external imports (`pg-587764f78a6c7a9c`), fixed in `b05ee6b3e171074d7747dbd0460c0c252f0db17e` (`next build --webpack`).
     2) `pg`, `ioredis`, and `zod` were listed under `devDependencies`, so `npm install --omit=dev next@16.5.0` pruned them on staging, fixed in `bc2e259ef40428626ca1799b6c0676624db522df`.
2. **Final Staging Sync (`bc2e259ef40428626ca1799b6c0676624db522df`):**
   - **Blocked by SSH `PerSourcePenalties` (`kex_exchange_identification: read: Connection reset by peer` on `129.225.77.49:22`).**
   - Therefore, deploying `bc2e259ef40428626ca1799b6c0676624db522df` (`npm ci --omit=dev` + webpack `.next` + `systemctl restart bankscart.service`) or rolling back to `pre-phase46-3e9f608.tar.gz` must be executed once the SSH penalty window clears.

## 2. Local Regression Summary (`bc2e259ef40428626ca1799b6c0676624db522df`)

- `npm test`: **2220 passed, 0 failed** (`18318 ms`)
- `npx tsc --noEmit`: **PASS** (0 errors)
- `npm run lint`: **PASS** (0 errors)
- `npm run build`: **PASS** (`next build --webpack`, 89/89 static pages)
- `npm audit --omit=dev`: **PASS** (`found 0 vulnerabilities`)
- `FINANCIAL_ENVIRONMENT=sandbox` and all `LIVE_*_ENABLED=false` preserved.
