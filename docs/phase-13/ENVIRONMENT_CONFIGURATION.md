# PHASE 13 — STAGING ENVIRONMENT CONFIGURATION & SECRETS MANAGEMENT

**Project:** LenDenClub — Retail Peer-to-Peer Lending Platform  
**Phase:** Phase 13 — Production-Grade Staging Infrastructure & Deployment Readiness  
**Operating Model:** Model A — Manual Marketplace Listing & Explicit Individual Lender Selection  
**Target Environment:** Isolated, non-production staging

---

## 1. Environment Separation Matrix

Four strictly separated configuration templates exist in the repository. Real secrets are never committed and are excluded via `.gitignore` (`.env*.local`, `.env.staging`, `.env.production`).

| Dimension | Development (`infrastructure/docker/.env.example`) | Automated Test (`.env.test.example`) | Isolated Staging (`.env.staging.example`) | Production Template (`.env.production.example`) |
| :--- | :--- | :--- | :--- | :--- |
| **`NODE_ENV` / `APP_ENV`** | `development` / `development` | `test` / `test` | `production` / `staging` | `production` / `production` |
| **Database Engine** | Local PG16 or PGlite fallback | PGlite (baseline) or isolated PG16 test DB | **Standalone PostgreSQL 16** (`DATABASE_REQUIRE_STANDALONE=true`) | Dedicated HA PostgreSQL 16 (`sslmode=verify-full`) |
| **Database Role Separation** | Local dev role | Isolated test role | **`lendenclub_migrator`** (DDL only) + **`lendenclub_app`** (DML only, `NOSUPERUSER`) | Separate KMS-rotated migrator & app roles |
| **Authentication Provider** | `staging_credentials` (dev persona switch only if `ENABLE_DEV_PERSONA_SWITCH=true`) | `staging_credentials` | `staging_credentials` (scrypt + TOTP MFA) or `oidc` adapter | External OIDC IdP (`AUTH_PROVIDER=oidc`) |
| **Persona Switching (`/api/role/switch`)** | Disabled by default; opt-in via explicit flag | **Disabled (`403`)** | **Permanently Disabled (`403`)** | **Permanently Disabled (`403`)** |
| **Session Cookies** | `HttpOnly`, `SameSite=Lax` | `HttpOnly`, `SameSite=Lax` | `HttpOnly`, `Secure`, `SameSite=Lax` + bound `ldc_csrf` | `HttpOnly`, `Secure`, `SameSite=Lax` + bound `ldc_csrf` |
| **Live Financial Execution** | **BLOCKED (`sandbox`)** | **BLOCKED (`sandbox`)** | **BLOCKED (`sandbox`)** | **BLOCKED until CoR (§12) + NOF (§13) + Bank Escrow + Dual Approval** |

---

## 2. Secrets Management & Rotation Policy

### 2.1 Secret Inventory
| Secret Variable | Minimum Strength | Injection Mechanism | Rotation Support |
| :--- | :--- | :--- | :--- |
| `POSTGRES_SUPERUSER_PASSWORD` | ≥ 32 random chars | Secrets Manager / untracked `.env.staging` (bootstrap only) | Never supplied to app container |
| `PG_MIGRATOR_PASSWORD` | ≥ 32 random chars | CI/CD migration runner secret only | Never supplied to runtime app container |
| `PG_APP_PASSWORD` | ≥ 32 random chars | Runtime container secret injection | Zero-downtime dual-role rotation |
| `REDIS_PASSWORD` | ≥ 32 random chars | Runtime container secret injection | Coordinated Redis ACL rollover |
| `SESSION_SECRET` | ≥ 32 random bytes (64 hex chars) | Runtime container secret injection | Zero-downtime rollover via `SESSION_SECRET_PREVIOUS` |
| `CSRF_SECRET` | ≥ 32 random bytes (64 hex chars) | Runtime container secret injection | Rotated alongside `SESSION_SECRET` |
| `ENCRYPTION_MASTER_KEY` | 64 hex chars (256-bit AES-GCM) | Cloud KMS / Secrets Manager | Key version wrapping required for production |
| `BLIND_INDEX_SALT` | ≥ 32 random bytes | Cloud KMS / Secrets Manager | Re-index migration required on rotation |
| `DOCUMENT_VAULT_MASTER_KEY` / `DOCUMENT_VAULT_TOKEN_SECRET` | 64 hex chars | Cloud KMS / Secrets Manager | KMS envelope rotation in production |
| `OIDC_CLIENT_SECRET` | IdP-issued secret | Secrets Manager (when external IdP enabled) | Dual-client secret rotation in IdP |

### 2.2 Secret Exposure Controls
- **No Browser Exposure:** None of the secret variables use the `NEXT_PUBLIC_` prefix.
- **No Log Leakage:** `EnvironmentSecurityValidator.sanitizeForLog()` redacts `password`, `secret`, `token`, `privatekey`, `authorization`, `cookie`, `account_number`, PostgreSQL URI credentials (`postgresql://[USER]:[REDACTED]@`), PAN (`ABCDE****F`), and Aadhaar (`XXXX-XXXX-1234`) before writing structured JSON logs.
- **No Health-Endpoint Leakage:** `/api/health` and `/api/ready` never return `DATABASE_URL`, passwords, secrets, stack traces, or customer PII.
- **Startup Validation:** `EnvironmentSecurityValidator.validate()` and `SessionManager.getActiveSecret()` fail closed in `staging` and `production` if required secrets are missing, contain placeholders (`REPLACE_WITH`, `dev_insecure`), are under 32 characters, or if `ENABLE_DEV_PERSONA_SWITCH=true`.

---

## 3. Network & Application Security Controls

1. **HTTP Security Headers (`src/middleware.ts`):**
   - `X-Content-Type-Options: nosniff`
   - `X-Frame-Options: DENY`
   - `Referrer-Policy: strict-origin-when-cross-origin`
   - `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()`
   - `Strict-Transport-Security: max-age=31536000; includeSubDomains` (in `staging` and `production`)
   - `Cache-Control: no-store, max-age=0` on all `/api/*` responses
   - `X-Request-Id` correlation header propagated on every request and response
2. **CSRF Protection (`src/middleware.ts` + `src/lib/auth/csrf.ts`):**
   - Enforced on all cookie-authenticated mutating requests (`POST`, `PUT`, `PATCH`, `DELETE`).
   - Validates `Sec-Fetch-Site`, `Origin` vs `Host`, double-submit `ldc_csrf` cookie vs `x-csrf-token` header, and SHA-256 binding against `SessionPayload.csrfTokenHash` via `crypto.timingSafeEqual`.
3. **Brute-Force & Login Abuse Protection:**
   - Dual-layer rate limiting via `SecurityRateLimiter` (IP + email sliding window) AND persistent PostgreSQL lockout (`auth_users.failed_login_attempts >= 5` → 15-minute `locked_until` returning HTTP `429`).
4. **TLS & Reverse Proxy Requirement (Staging/Production):**
   - Containers bind strictly to `127.0.0.1` (`docker-compose.staging.yml`). External TLS 1.3 termination and HTTPS redirect must be handled by the staging reverse proxy / ingress controller (`nginx` / cloud ALB) forwarding `X-Forwarded-Proto: https`.
5. **Honest Security Audit Boundary:**
   - Passing internal automated security, RBAC, and CSRF tests does **not** constitute an independent penetration test, CERT-In empanelled VAPT, or RBI IS audit. External security assessment remains a mandatory pre-production prerequisite.
