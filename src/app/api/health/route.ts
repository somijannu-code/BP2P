// =============================================================================
// Application Liveness Endpoint (/api/health)
// Phase 13 Workstream F: Reports strictly that the application process is alive.
// Never exposes database passwords, session secrets, tokens, PII, or stack traces.
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { SessionManager } from '@/lib/auth/session';
import { StructuredLogger } from '@/lib/infra/structured-logger';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const correlationId = req.headers.get('x-request-id') || StructuredLogger.generateCorrelationId();
  const uptimeSeconds = process.uptime();
  const memoryUsage = process.memoryUsage();

  return NextResponse.json(
    {
      probe: 'liveness',
      status: 'UP',
      service: 'lendenclub-p2p-platform',
      instanceId: process.env.INSTANCE_ID || `pid-${process.pid}`,
      version: '1.0.0',
      correlationId,
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(uptimeSeconds),
      appEnvironment: SessionManager.getAppEnv(),
      sandboxMode: true,
      memory: {
        rssMb: Math.round(memoryUsage.rss / 1024 / 1024),
        heapUsedMb: Math.round(memoryUsage.heapUsed / 1024 / 1024),
        heapTotalMb: Math.round(memoryUsage.heapTotal / 1024 / 1024),
      },
    },
    {
      status: 200,
      headers: {
        'X-Request-Id': correlationId,
        'Cache-Control': 'no-store',
      },
    }
  );
}
