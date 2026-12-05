# PHASE 56.5 — NEON BACKUP & RESTORE

**Verification Timestamp:** `2026-12-05T12:06:19+05:30`  
**Classification:** **`FAIL` (`pg_dump 16.16` vs Neon Server `18.7` Version Mismatch)** / **`BLOCKED`**

---

## 1. Executed Command & Actual Failure Result

Executed `/opt/homebrew/opt/postgresql@16/bin/pg_dump -Fc` directly against the isolated Neon `neondb` `DATABASE_URL`:

```
exitCode: 1
pg_dump: error: aborting because of server version mismatch
pg_dump: detail: server version: 18.7 (3190d2f); pg_dump version: 16.16 (Homebrew)
```

## 2. Classification Breakdown

| Check | Classification | Verified Detail |
| :--- | :--- | :--- |
| Custom-format `pg_dump -Fc` (`16.16`) on Neon `18.7` | **`FAIL`** | Aborted with `server version mismatch` (`18.7 > 16.16`) |
| Archive verify & `CloudBackupService` encrypt (Neon) | **`BLOCKED`** | Blocked on upstream `pg_dump` version mismatch |
| Isolated restore & cloud timing measurement | **`NOT_TESTED`** | Strictly kept separate from Phase 56.4 local loopback PG 16.16 proof (`298 ms`) |
| Side-effect finding (`-pooler` + `pg_dump`) | **`PASS` (Finding Recorded)** | Attempting `pg_dump` over Neon's `-pooler` endpoint ran `set_config('search_path', '', false)` before aborting, polluting a pooled backend until `SET search_path TO public` was issued |

## 3. Remediation Required

1. Use PostgreSQL `18.x` client tooling (`pg_dump >= 18`) **or** pin the non-production Neon branch to PostgreSQL `16`, and target an **unpooled direct** Neon hostname (never `-pooler`) for `pg_dump` / `pg_restore`.
