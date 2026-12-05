// =============================================================================
// Phase 56.1: Local / Systemd-Ready SLO Monitoring Runner
// Polls /api/health and /api/ready, evaluates SLO thresholds & recovery state,
// and logs redacted JSON alerts. External webhook delivery remains optional
// and inactive until BACKUP_ALERT_WEBHOOK_URL / ALERT_WEBHOOK_URL is supplied.
// =============================================================================

import { evaluateSloTransition } from '../../src/lib/infra/slo-monitor';
import { StructuredLogger } from '../../src/lib/infra/structured-logger';

async function runOnce(baseUrl: string, prevIds: string[]): Promise<string[]> {
  let healthStatus = 0;
  let readyStatus = 0;
  let dbLatencyMs = 9999;
  let redisLatencyMs = 9999;

  try {
    const hRes = await fetch(`${baseUrl}/api/health`);
    healthStatus = hRes.status;
  } catch {
    healthStatus = 0;
  }

  try {
    const rRes = await fetch(`${baseUrl}/api/ready`);
    readyStatus = rRes.status;
    if (rRes.ok) {
      const body = (await rRes.json()) as {
        checks?: {
          database?: { latencyMs?: number };
          redis?: { latencyMs?: number };
        };
      };
      dbLatencyMs = Number(body.checks?.database?.latencyMs ?? 9999);
      redisLatencyMs = Number(body.checks?.redis?.latencyMs ?? 9999);
    }
  } catch {
    readyStatus = 0;
  }

  const transition = evaluateSloTransition(prevIds, {
    healthHttpStatus: healthStatus,
    readyHttpStatus: readyStatus,
    dbLatencyMs,
    redisLatencyMs,
    http5xxCount5m: readyStatus >= 500 ? 1 : 0,
    authFailureCount5m: 0,
    lastBackupAgeHours: 0,
    backupFailed: false,
  });

  if (transition.newlyTriggered.length > 0) {
    StructuredLogger.warn('SLO_ALERTS_TRIGGERED', { alerts: transition.newlyTriggered });
  }
  if (transition.recoveredIds.length > 0) {
    StructuredLogger.info('SLO_ALERTS_RECOVERED', { recoveredIds: transition.recoveredIds });
  }
  if (transition.active.length === 0 && transition.recoveredIds.length === 0) {
    StructuredLogger.info('SLO_MONITOR_OK', { healthStatus, readyStatus, dbLatencyMs, redisLatencyMs });
  }

  return transition.active.map((a) => a.id);
}

if (require.main === module) {
  const baseUrl = (process.env.MONITOR_TARGET_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');
  runOnce(baseUrl, [])
    .then((activeIds) => {
      if (activeIds.length > 0) process.exitCode = 1;
    })
    .catch((err) => {
      StructuredLogger.error('SLO_MONITOR_RUNNER_FAILED', err);
      process.exitCode = 1;
    });
}
