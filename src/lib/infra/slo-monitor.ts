// =============================================================================
// Phase 56: Production SLO & Incident Alert Evaluator
// Evaluates health, readiness, database/Redis latency, 5xx rates, auth anomalies,
// and backup age against declarative alert thresholds without external billing.
// =============================================================================

export type AlertSeverity = 'P1' | 'P2' | 'P3';

export interface TelemetrySample {
  healthHttpStatus: number;
  readyHttpStatus: number;
  dbLatencyMs: number;
  redisLatencyMs: number;
  http5xxCount5m: number;
  authFailureCount5m: number;
  lastBackupAgeHours: number;
  backupFailed: boolean;
}

export interface TriggeredAlert {
  id: string;
  severity: AlertSeverity;
  metric: string;
  message: string;
}

export function evaluateSloAlerts(sample: TelemetrySample): TriggeredAlert[] {
  const alerts: TriggeredAlert[] = [];

  if (sample.healthHttpStatus !== 200 || sample.readyHttpStatus !== 200) {
    alerts.push({
      id: 'APP_AVAILABILITY_DEGRADED',
      severity: 'P1',
      metric: 'health_ready_http',
      message: `Endpoint unhealthy: health=${sample.healthHttpStatus}, ready=${sample.readyHttpStatus}`,
    });
  }
  if (sample.dbLatencyMs > 1500) {
    alerts.push({
      id: 'POSTGRES_HIGH_LATENCY',
      severity: 'P2',
      metric: 'db_latency_ms',
      message: `PostgreSQL probe latency ${sample.dbLatencyMs}ms exceeds 1500ms threshold`,
    });
  }
  if (sample.redisLatencyMs > 250) {
    alerts.push({
      id: 'REDIS_HIGH_LATENCY',
      severity: 'P2',
      metric: 'redis_latency_ms',
      message: `Redis probe latency ${sample.redisLatencyMs}ms exceeds 250ms threshold`,
    });
  }
  if (sample.http5xxCount5m >= 5) {
    alerts.push({
      id: 'HTTP_5XX_SPIKE',
      severity: 'P1',
      metric: 'http_5xx_5m',
      message: `Observed ${sample.http5xxCount5m} HTTP 5xx responses in 5m window`,
    });
  }
  if (sample.authFailureCount5m >= 50) {
    alerts.push({
      id: 'AUTH_ANOMALY_BURST',
      severity: 'P2',
      metric: 'auth_failures_5m',
      message: `Observed ${sample.authFailureCount5m} failed auth attempts in 5m window`,
    });
  }
  if (sample.backupFailed || sample.lastBackupAgeHours > 26) {
    alerts.push({
      id: 'BACKUP_SLO_BREACH',
      severity: 'P1',
      metric: 'backup_freshness',
      message: `Backup alert: failed=${sample.backupFailed}, ageHours=${sample.lastBackupAgeHours}`,
    });
  }

  return alerts;
}

export interface AlertTransitionResult {
  active: TriggeredAlert[];
  newlyTriggered: TriggeredAlert[];
  recoveredIds: string[];
}

export function evaluateSloTransition(
  previousActiveIds: string[],
  sample: TelemetrySample
): AlertTransitionResult {
  const active = evaluateSloAlerts(sample);
  const activeIds = new Set(active.map((a) => a.id));
  const prevSet = new Set(previousActiveIds);

  return {
    active,
    newlyTriggered: active.filter((a) => !prevSet.has(a.id)),
    recoveredIds: previousActiveIds.filter((id) => !activeIds.has(id)),
  };
}
