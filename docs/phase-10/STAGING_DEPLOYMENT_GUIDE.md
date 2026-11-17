# Phase 10 Staging Deployment Guide
## Repeatable Deployment, Service Orchestration & Health Verification

**Project:** LenDenClub Institutional Indian P2P Lending Platform (`lendenclub-p2p-platform`)  
**Parent Phase:** Phase 9.1 — Regulatory Accuracy & Final Evidence Corrections  
**Current Phase:** Phase 10 — Controlled Staging Deployment, End-to-End UAT & Operational Acceptance  
**Operating Model:** Model A — Manual Marketplace & Explicit Individual Lender Selection  
**Date:** 2026-11-17T13:52:00+05:30  
**Environment:** Staging (`NODE_ENV=staging`, `PORT=3000`)  

---

## 1. Prerequisites & Toolchain Verification

To ensure deterministic deployment in isolated staging, the host environment must meet the following baseline requirements:

| Tool / Dependency | Version Requirement | Purpose in Staging |
| :--- | :--- | :--- |
| **Node.js** | `>= 18.17.0` (Verified: v20.x / v22.x) | Core application runtime & API execution |
| **npm** | `>= 9.0.0` (Verified: v10.x) | Package management and lifecycle execution |
| **Google Chrome** | `>= 120.0` (Headless CDP) | Automated browser UAT and screenshot capture |
| **curl / jq** | POSIX compliant | Health probe inspection and JSON parsing |
| **bash / zsh** | Standard POSIX shell | Orchestration scripting |

---

## 2. Step-by-Step Staging Startup Sequence

Staging deployment must strictly follow a 5-step serialized startup order:

```
+----------------------------------------------------------------------------------------------------+
|                                    STAGING STARTUP ORDER                                           |
+-------------------+--------------------------------------------------------------------------------+
| Step 1: Config    | Validate environment configuration (`NODE_ENV=staging`, `SANDBOX_MODE=true`). |
| Step 2: Schema    | Apply migrations 001 through 012 idempotently via `MigrationRunner`.           |
| Step 3: Ingress   | Bind Next.js standalone release server to `127.0.0.1:3000`.                    |
| Step 4: Probes    | Poll `/api/health` and `/api/ready` until HTTP 200 is achieved.                |
| Step 5: Gate Check| Assert that `liveBankingAllowed === false` and `isRbiRegistrationGranted===false|
+-------------------+--------------------------------------------------------------------------------+
```

### Automated Single-Command Startup:
```bash
$ ./scripts/staging-up.sh
```

### Startup Log Output:
```text
=================================================================
STARTING LENDENCLUB STAGING ENVIRONMENT (PORT: 3000)
=================================================================
1. Checking runtime toolchain...
v22.23.4
10.9.9
2. Applying and verifying database migrations (001 - 012)...
Database verified. Applied migrations count: 12
3. Staging server already listening on port 3000.
4. Executing health check validation...
=================================================================
STAGING HEALTH CHECK: http://127.0.0.1:3000
=================================================================
1. Checking Liveness Probe (/api/health)... PASSED (status: UP)
2. Checking Deep Readiness Probe (/api/ready)... PASSED (status: READY)
3. Verifying Safety Execution Gates (Fail-Closed)... PASSED (Live Banking: FALSE, RBI Registration: FALSE)
4. Verifying Relational DB & Adapter Simulators... PASSED (DB: UP, Fineract: SIMULATED, Escrow: SIMULATED)
=================================================================
ALL STAGING HEALTH & SAFETY GATES CONFIRMED OPERATIONAL
=================================================================
=================================================================
STAGING ENVIRONMENT OPERATIONAL ON http://127.0.0.1:3000
=================================================================
```

---

## 3. Staging Health Check Script (`scripts/staging-health-check.sh`)

The staging health check script validates four critical system dimensions:
1. **Liveness Probe (`/api/health`):** Verifies that the Node.js process is responsive, reporting memory RSS and uptime metrics.
2. **Deep Readiness Probe (`/api/ready`):** Connects to the underlying database, verifies simulator adapters, and measures latency.
3. **Safety Execution Gates:** Fails with exit code 2 if `liveBankingAllowed` or `isRbiRegistrationGranted` ever reports `true`.
4. **Simulator Adapter Status:** Verifies that Apache Fineract and Dual Escrow Bank adapters are running in `SIMULATED` mode.

### Execution:
```bash
$ ./scripts/staging-health-check.sh
# Exit code 0: All gates operational
```

---

## 4. Staging Teardown Script (`scripts/staging-down.sh`)

Gracefully stops the staging server, sending SIGTERM followed by SIGKILL if required:
```bash
$ ./scripts/staging-down.sh
=================================================================
STOPPING LENDENCLUB STAGING ENVIRONMENT (PORT: 3000)
=================================================================
Terminating process(es) on port 3000: 6609
Staging server on port 3000 stopped successfully.
=================================================================
STAGING TEARDOWN COMPLETE
=================================================================
```

---

## 5. Troubleshooting & Operational Runbooks

| Symptom | Root Cause | Remediation Procedure |
| :--- | :--- | :--- |
| `Port 3000 already in use` | Zombie or lingering Node.js process | Run `./scripts/staging-down.sh`, wait 2 seconds, re-run `./scripts/staging-up.sh`. |
| `Readiness returns DOWN` | Database schema unmigrated | Run `npx tsx src/db/migrate.ts` manually to apply migrations `001` through `012`. |
| `Critical Safety Violation` | `SANDBOX_MODE` set to false or execution gate bypassed | Immediate halt. Inspect `.env` and `src/lib/safety/execution-gate.ts`. Ensure `isLiveBankingAllowed === false`. |
| `Simulators report DOWN` | Core adapter initialization failure | Inspect `StructuredLogger` output for unhandled adapter exceptions. |
