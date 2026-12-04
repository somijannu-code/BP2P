# PHASE 56 — MONITORING AND INCIDENT RESPONSE

**Implemented Evaluator:** [src/lib/infra/slo-monitor.ts](file:///Users/apple/Downloads/lendenclub-p2p-platform/src/lib/infra/slo-monitor.ts)  
**Declarative Alert Config:** [infrastructure/monitoring/bankscart-alerts.json](file:///Users/apple/Downloads/lendenclub-p2p-platform/infrastructure/monitoring/bankscart-alerts.json)  
**Verified Test:** `P56-SLO-01` in [tests/phase56/production-foundation.test.ts](file:///Users/apple/Downloads/lendenclub-p2p-platform/tests/phase56/production-foundation.test.ts)

---

## 1. Alert Definitions & Severity Matrix

| Alert ID | Severity | Trigger Condition | Runbook Action |
| :--- | :--- | :--- | :--- |
| `APP_AVAILABILITY_DEGRADED` | **P1** | `/api/health != 200 \|\| /api/ready != 200` | Check `journalctl -u bankscart.service`, `nginx`, and DB/Redis; rollback via `bankscart-runcommand-deploy rollback` if recent deploy. |
| `HTTP_5XX_SPIKE` | **P1** | `http5xxCount5m >= 5` | Inspect `StructuredLogger` trace IDs & Nginx error logs; isolate failing route or rollback. |
| `BACKUP_SLO_BREACH` | **P1** | `backupFailed \|\| lastBackupAgeHours > 26` | Verify `BACKUP_ALERT_WEBHOOK_URL`, disk/S3 permissions, and re-run `bankscart-dr-drill`. |
| `POSTGRES_HIGH_LATENCY` | **P2** | `dbLatencyMs > 1500` | Inspect pool saturation (`pg.Pool` max=10), long-running queries, and Neon/PG health. |
| `REDIS_HIGH_LATENCY` | **P2** | `redisLatencyMs > 250` | Inspect Upstash/Redis TLS latency, memory eviction, and connection reuse. |
| `AUTH_ANOMALY_BURST` | **P2** | `authFailureCount5m >= 50` | Inspect IP rate-limit logs and `firewalld`/`fail2ban` telemetry. |

## 2. Production Gap

- Paid external alerting / OCI Logging / SIEM sinks are **not** connected yet (awaiting owner approval).
