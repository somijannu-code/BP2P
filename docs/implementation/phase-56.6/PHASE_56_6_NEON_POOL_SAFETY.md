# PHASE 56.6 — NEON CONNECTION POOL SAFETY (`search_path`)

**Verification Timestamp:** `2026-12-05T13:00:00+05:30` (run `task-31108` completed `07:27:03Z`)  
**Overall Classification:** **`PASS`**

---

## 1. Root-Cause Findings for Phase 56.5 `search_path=''` Incident

- In Phase 56.5, executing `pg_dump` (`16.16`) against Neon's PgBouncer **`-pooler`** endpoint caused `pg_dump` to issue `SELECT pg_catalog.set_config('search_path', '', false);` before aborting on version mismatch, leaving a pooled backend connection with `search_path=''` (`current_schema() = null`) until `SET search_path TO public` cleared it.
- Neon's `-pooler` also rejects startup packet `-c search_path=...` (`08P01: unsupported startup parameter in options: search_path`).

## 2. Pool Safety Matrix (Fresh, Transaction-Scoped & Reused Connections)

| Test Scenario | Classification | Verified Query Output |
| :--- | :--- | :--- |
| `4` fresh queries across `-pooler` `pg.Pool` | **`PASS`** | All `4` returned `current_schema() = "public"`, `search_path = "\"$user\", public"` |
| Transaction-scoped `SET LOCAL search_path TO ''` | **`PASS`** | Inside TX: `cs: null, sp: "\"\""`; immediately after `COMMIT` on same connection: `cs: "public", sp: "\"$user\", public"` (zero session leakage) |
| `4` reused pooled queries post-release | **`PASS`** | All `4` returned `cs: "public"`, `sp: "\"$user\", public"`, `schema_migrations = 39` |
| `PostgresConnectionManager` (`getDb()`) concurrent reuse | **`PASS`** | Concurrent `schema_migrations` (`39`), `participants` (`0`), `auth_users` (`0`) all resolved `public` |

Operational rule enforced: `pg_dump` / `pg_restore` must always target the **unpooled direct** Neon hostname, never `-pooler`. No global database configuration changes were made.
