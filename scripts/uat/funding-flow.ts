// =============================================================================
// Phase 65D UAT helper: lenders fund an agreement through the API before disbursement.
// Operations opens the funding call; each lender pays their own commitment (explicit action,
// Model A) from their own verified bank account — simulated in sandbox, no real money.
// =============================================================================

import type { ReadyAgreementContext } from './phase60-agreement-flow';
import { call } from './uat-kit';
import { POST as openFundingCall } from '../../src/app/api/v1/operations/funding-calls/route';
import { POST as payPayin } from '../../src/app/api/v1/lender/payins/[id]/pay/route';
import { GET as listPayins } from '../../src/app/api/v1/lender/payins/route';
import { istBusinessDate } from '../../src/lib/servicing/date-utils';

export async function openFundingCallViaApi(ctx: ReadyAgreementContext) {
  const { rec, borrower, lenders, maker, agreementId } = ctx;
  const path = '/api/v1/operations/funding-calls';
  const byBorrower = await call(openFundingCall, path, borrower.token, { agreementId });
  const byLender = await call(openFundingCall, path, lenders[0].token, { agreementId });
  rec.step('FUNDING_CALL_REFUSED_FOR_CUSTOMERS', byBorrower.status === 403 && byLender.status === 403, { borrower: byBorrower.status, lender: byLender.status });
  const opened = await call(openFundingCall, path, maker.token, { agreementId });
  const replay = await call(openFundingCall, path, maker.token, { agreementId });
  const fundingCallId = String(opened.json?.fundingCall?.id ?? '');
  rec.step('FUNDING_CALL_OPENED_IDEMPOTENT', opened.status === 201 && opened.json?.fundingCall?.status === 'OPEN' && replay.status === 200 && String(replay.json?.fundingCall?.id) === fundingCallId,
    { status: opened.status, replay: replay.status, error: opened.json?.error });
  if (!fundingCallId) throw new Error(`Funding call failed: ${opened.json?.error || opened.status}`);
  const payinIds: string[] = [];
  for (const l of lenders) {
    const list = await call(listPayins, '/api/v1/lender/payins', l.token);
    const mine = (list.json?.payins || []).find((p: any) => String(p.agreement_id) === String(agreementId));
    payinIds.push(String(mine?.id ?? ''));
  }
  rec.step('EACH_LENDER_SEES_ONLY_OWN_PAYIN', payinIds.every(Boolean) && new Set(payinIds).size === lenders.length, { payinIds });
  return { fundingCallId, payinIds };
}

export async function fundAgreementViaApi(ctx: ReadyAgreementContext) {
  const { db, rec, borrower, lenders } = ctx;
  const { fundingCallId, payinIds } = await openFundingCallViaApi(ctx);
  const payPath = (id: string) => `/api/v1/lender/payins/${id}/pay`;
  const cross = await call(payPayin, payPath(payinIds[1]), lenders[0].token, {}, { id: payinIds[1] });
  const byBorrower = await call(payPayin, payPath(payinIds[0]), borrower.token, {}, { id: payinIds[0] });
  rec.step('PAYIN_ONLY_BY_ITS_OWN_LENDER', cross.status === 404 && byBorrower.status === 403, { cross: cross.status, borrower: byBorrower.status });

  for (let i = 0; i < lenders.length; i++) {
    const r = await call(payPayin, payPath(payinIds[i]), lenders[i].token, { idempotencyKey: `uat-${rec.tag}-payin-${i}` }, { id: payinIds[i] });
    const again = await call(payPayin, payPath(payinIds[i]), lenders[i].token, {}, { id: payinIds[i] });
    const row = (await db.query('SELECT * FROM p2p_lender_payins WHERE id = $1;', [payinIds[i]])).rows[0];
    const recv = row?.received_on instanceof Date ? row.received_on.toISOString().slice(0, 10) : String(row?.received_on || '').slice(0, 10);
    rec.step(`LENDER_${i + 1}_PAYIN_RECEIVED`, r.status === 201 && again.status === 200 && row?.status === 'RECEIVED' && recv === istBusinessDate()
      && /^X/.test(String(row?.source_account_masked)) && !!row?.simulation_marker,
      { status: r.status, replay: again.status, payin: row?.status, receivedOn: recv, error: r.json?.error });
  }
  const fc = (await db.query('SELECT status FROM p2p_funding_calls WHERE id = $1;', [fundingCallId])).rows[0];
  rec.step('FUNDING_CALL_FUNDED_WHEN_ALL_PAID', fc?.status === 'FUNDED', { status: fc?.status });
  return { fundingCallId, payinIds };
}
