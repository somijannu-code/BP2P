# PHASE 56.5 — AUTHENTICATED END-TO-END UAT (LIVE NEON + UPSTASH)

**Verification Timestamp:** `2026-12-05T12:12:11+05:30`  
**Runtime:** Real `next start -H 127.0.0.1 -p 3199` connected to Neon (`neondb`) + Upstash (`enough-starfish-241895.upstash.io`)  
**Overall Classification:** **`PASS` (Core Auth, Security, Compliance, Ops & Discovery)** with **`NOT_TESTED`** noted for post-KYC commitment loop

---

## 1. Real HTTP UAT Matrix (Synthetic Users Only, Sandbox Mode)

| Domain / Scenario | Classification | Verified HTTP Status & Behavior |
| :--- | :--- | :--- |
| `/api/health` & `/api/ready` | **`PASS`** | `200` / `200` (`database: UP`, `migrations: 39/39`, `redis: UP` `REAL_REDIS`) |
| Unauthenticated admin boundary | **`PASS`** | `GET /api/v1/admin/analytics` -> `401` |
| Privileged self-registration block | **`PASS`** | `POST /api/v1/auth/register` (`ADMIN`) -> `403` (`PRIVILEGED_SELF_REGISTRATION_FORBIDDEN`) |
| Model A auto-invest/FMPP block | **`PASS`** | `GET` & `POST /api/v1/marketplace/auto-invest` -> `403` (`AUTOMATED_POOLING_PROHIBITED`) |
| **Borrower:** Register + MFA enroll + TOTP login | **`PASS`** | Register -> `201`; login without TOTP -> `401` (`MFA_REQUIRED`); TOTP login -> `200`; `/auth/session` -> `200` |
| **Borrower:** CSRF guard + validation + draft + gates | **`PASS`** | Missing `x-csrf-token` -> `403` (`CSRF_TOKEN_INVALID`); `0` amount -> `400`; valid draft -> `201` (`DRAFT`); submit no consent -> `400`; submit pre-KYC -> `400` (`ELIGIBILITY_GATE_FAILED`); admin RBAC -> `403` |
| **Lender:** Register, login, discovery, exposure, RBAC | **`PASS`** | Register -> `201`, login -> `200`, `/marketplace/listings` -> `200` (`0` approved listings), `/lender/commitments/exposure` -> `200`, `/lender/commitments` -> `200`, admin RBAC -> `403` |
| **Lender / Ops:** End-to-end KYC -> Maker-Checker approval -> Manual commitment -> Withdrawal | **`NOT_TESTED`** | Upstream borrower draft remained cleanly gated at `ELIGIBILITY_GATE_FAILED` prior to KYC onboarding completion |
| **Operations:** Maker/Checker auth, dashboard, audit logs | **`PASS`** | Maker login -> `200`, Checker login -> `200`, `/admin/overview` -> `200`, `/admin/audit-logs` -> `200` |
| **Compliance:** Auth, compliance centre, evidence gate | **`PASS`** | Compliance login -> `200`, `/admin/compliance-centre` -> `200` (`blockersCount: 9`, fail-closed regulatory gate intact) |
| **Security:** Session revocation, lockout `429`, Redis recovery | **`PASS`** | `/auth/revoke` -> `200`; replayed revoked session -> `401`; 6th failed login -> `429`; outage -> `DEGRADED_DISCONNECTED`; restore -> `REAL_REDIS` |
| Teardown & isolation cleanup | **`PASS`** | Scoped cleanup verified: `remainingParticipants: 0`, `remainingAuthUsers: 0`, `remainingLoanReqs: 0`, `redisDbSize: 0` |
