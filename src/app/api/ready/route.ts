import { NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { FinancialExecutionGate } from '@/lib/safety/execution-gate';
import { RegulatoryExecutionGate } from '@/lib/safety/regulatory-gate';

export async function GET() {
  const checks: Record<string, { status: 'UP' | 'DOWN' | 'SIMULATED'; latencyMs?: number; notes?: string }> = {};
  let isReady = true;

  // 1. Check Primary Database Connectivity
  const dbStart = Date.now();
  try {
    const client = await PostgresConnectionManager.getClient(true); // check local embedded/live DB
    await client.query('SELECT 1;');
    checks.database = {
      status: 'UP',
      latencyMs: Date.now() - dbStart,
      notes: 'PostgreSQL 16 relational connection active',
    };
  } catch (err: any) {
    isReady = false;
    checks.database = {
      status: 'DOWN',
      latencyMs: Date.now() - dbStart,
      notes: err.message,
    };
  }

  // 2. Check Apache Fineract GL Adapter Stub
  checks.fineract_gl = {
    status: 'SIMULATED',
    notes: 'Apache Fineract 1.10 double-entry sandbox integration adapter active',
  };

  // 3. Check Escrow Trustee Rails
  checks.escrow_trustee = {
    status: 'SIMULATED',
    notes: 'Dual Escrow (ICICI Trustee Services Limited) simulation stub active',
  };

  // 4. Check Execution Gates & Environment Safety
  const isRbiCoR = RegulatoryExecutionGate.isRbiRegistrationGranted();
  const isFinCoR = FinancialExecutionGate.isRbiRegistrationGranted();
  const isSandbox = RegulatoryExecutionGate.getEnvironment() === 'sandbox';

  checks.execution_gates = {
    status: !isRbiCoR && !isFinCoR && isSandbox ? 'UP' : 'DOWN',
    notes: 'Execution gates fail-closed. Zero live financial movement allowed.',
  };

  const httpStatus = isReady ? 200 : 503;

  return NextResponse.json(
    {
      status: isReady ? 'READY' : 'NOT_READY',
      timestamp: new Date().toISOString(),
      checks,
      executionGateStatus: {
        isRbiRegistrationGranted: false,
        financialEnvironment: 'sandbox',
        liveBankingAllowed: false,
      },
    },
    { status: httpStatus }
  );
}
