// =============================================================================
// Structured JSON Logger with Correlation IDs & Automated PII Redaction
// Phase 9 Observability: CloudWatch / Datadog / OpenTelemetry Compatible JSON Logs
// Enforces: ISO 8601 timestamps, trace correlation, zero credential/PII leakage
// =============================================================================

import crypto from 'crypto';
import { EnvironmentSecurityValidator } from '../security/env-validator';

export type LogLevel = 'DEBUG' | 'INFO' | 'WARN' | 'ERROR' | 'AUDIT';

export interface LogContext {
  correlationId?: string;
  userId?: string;
  userRole?: string;
  action?: string;
  resource?: string;
  ipAddress?: string;
  durationMs?: number;
  [key: string]: any;
}

export class StructuredLogger {
  private static serviceName = 'lendenclub-p2p-platform';

  public static generateCorrelationId(): string {
    return `req_${crypto.randomBytes(8).toString('hex')}`;
  }

  private static log(level: LogLevel, message: string, context?: LogContext): void {
    const timestamp = new Date().toISOString();
    const sanitizedContext = context ? EnvironmentSecurityValidator.sanitizeForLog(context) : {};

    const entry = {
      timestamp,
      service: this.serviceName,
      level,
      message: EnvironmentSecurityValidator.sanitizeForLog(message),
      ...sanitizedContext,
    };

    const json = JSON.stringify(entry);

    if (level === 'ERROR') {
      console.error(json);
    } else if (level === 'WARN') {
      console.warn(json);
    } else {
      console.log(json);
    }
  }

  public static debug(message: string, context?: LogContext): void {
    if (process.env.NODE_ENV !== 'production') {
      this.log('DEBUG', message, context);
    }
  }

  public static info(message: string, context?: LogContext): void {
    this.log('INFO', message, context);
  }

  public static warn(message: string, context?: LogContext): void {
    this.log('WARN', message, context);
  }

  public static error(message: string, error?: any, context?: LogContext): void {
    const errorDetails =
      error instanceof Error
        ? { error: EnvironmentSecurityValidator.sanitizeForLog(error) }
        : error !== undefined
          ? { errorRaw: EnvironmentSecurityValidator.sanitizeForLog(String(error)) }
          : {};

    this.log('ERROR', message, { ...context, ...errorDetails });
  }

  public static audit(action: string, actorId: string, resource: string, outcome: 'SUCCESS' | 'DENIED' | 'FAILED', details?: any): void {
    this.log('AUDIT', `AUDIT_EVENT: ${action}`, {
      actorId,
      action,
      resource,
      outcome,
      auditTimestamp: new Date().toISOString(),
      details: details ? EnvironmentSecurityValidator.sanitizeForLog(details) : undefined,
    });
  }
}
