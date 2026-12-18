// Phase 71: account emails really send when a provider is configured, and say so honestly when not.
// Stubbed transport only — no real email is ever sent from tests.
import * as fs from 'fs';
import * as path from 'path';
import { PostgresConnectionManager } from '../../src/db/client';
import { UatRecorder, newTag, call, createParticipantUser, disableUatData } from '../../scripts/uat/uat-kit';
import { resolveEmailTransport } from '../../src/lib/notifications/provider';
import { sendVerificationEmail, isEmailDeliveryConfigured } from '../../src/lib/notifications/auth-emails';
import { isSandboxVerificationLinkAllowed } from '../../src/lib/onboarding/email-verification';
import { POST as recoveryPost } from '../../src/app/api/v1/auth/recovery/route';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

const EMAIL_KEYS = ['EMAIL_PROVIDER_NAME', 'EMAIL_PROVIDER_API_URL', 'EMAIL_PROVIDER_API_KEY', 'EMAIL_FROM_ADDRESS'];

export async function runPhase71EmailTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 71: account emails (verification, password reset) — honest delivery');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`71E ${name}: ${JSON.stringify(detail ?? '').slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };
  const saved = { ...process.env };
  const realFetch = globalThis.fetch;
  const sent: { url: string; body: any; headers: any }[] = [];
  const db: any = await PostgresConnectionManager.getClient();
  const rec = new UatRecorder(newTag('p71e'));
  const clearEmailEnv = () => { for (const k of EMAIL_KEYS) delete process.env[k]; };
  const stubResendTransport = () => {
    process.env.EMAIL_PROVIDER_NAME = 'resend';
    process.env.EMAIL_PROVIDER_API_KEY = 're_test_key';
    process.env.EMAIL_FROM_ADDRESS = 'Bankscart <no-reply@example.test>';
    (globalThis as any).fetch = async (url: any, init: any) => {
      sent.push({ url: String(url), body: JSON.parse(init?.body || '{}'), headers: init?.headers || {} });
      return new Response(JSON.stringify({ id: 'stub-1' }), { status: 200, headers: { 'content-type': 'application/json' } });
    };
  };

  try {
    // ---- Transport resolution ---------------------------------------------------------------
    clearEmailEnv();
    check('71E.1 no email settings → not configured', !resolveEmailTransport(process.env).configured && !isEmailDeliveryConfigured());
    check('71E.2 Resend needs both key and from-address',
      !resolveEmailTransport({ EMAIL_PROVIDER_NAME: 'resend', EMAIL_PROVIDER_API_KEY: 'k' } as any).configured
      && resolveEmailTransport({ EMAIL_PROVIDER_NAME: 'resend', EMAIL_PROVIDER_API_KEY: 'k', EMAIL_FROM_ADDRESS: 'a@b.c' } as any).configured);
    check('71E.3 generic HTTPS gateway = URL + key',
      resolveEmailTransport({ EMAIL_PROVIDER_API_URL: 'https://mail.example.test/send', EMAIL_PROVIDER_API_KEY: 'k' } as any).kind === 'generic');

    // ---- Not configured: never claims sent -------------------------------------------------
    clearEmailEnv();
    const nc = await sendVerificationEmail(db, { email: `nc-${rec.tag}@example.test`, rawToken: 'a'.repeat(64) });
    check('71E.4 verification email with no provider → NOT_CONFIGURED (not SENT)', nc === 'NOT_CONFIGURED', nc);

    // ---- Configured: actually dispatched ---------------------------------------------------
    stubResendTransport();
    sent.length = 0;
    const ok = await sendVerificationEmail(db, { email: `ok-${rec.tag}@example.test`, rawToken: 'b'.repeat(64) });
    const msg = sent[0];
    check('71E.5 verification email with provider → SENT and one dispatch', ok === 'SENT' && sent.length === 1, { ok, n: sent.length });
    check('71E.6 Resend body shape (from, to[], subject, text) with the verify link',
      !!msg && msg.body.from === process.env.EMAIL_FROM_ADDRESS && Array.isArray(msg.body.to) && /\/verify-email\?token=b{64}/.test(msg.body.text || ''),
      msg?.body);
    check('71E.7 bearer auth sent to the provider', !!msg && String(msg.headers.Authorization || '').startsWith('Bearer '));

    // ---- Sandbox link rule ------------------------------------------------------------------
    check('71E.8 sandbox verify link only in sandbox and never in production',
      isSandboxVerificationLinkAllowed({ FINANCIAL_ENVIRONMENT: 'sandbox', APP_ENV: 'staging' } as any)
      && !isSandboxVerificationLinkAllowed({ FINANCIAL_ENVIRONMENT: 'sandbox', APP_ENV: 'production' } as any)
      && !isSandboxVerificationLinkAllowed({ FINANCIAL_ENVIRONMENT: 'live', APP_ENV: 'staging' } as any));

    // ---- Password recovery -----------------------------------------------------------------
    clearEmailEnv();
    (globalThis as any).fetch = realFetch;
    const r0 = await call(recoveryPost, '/api/v1/auth/recovery', null, { action: 'REQUEST', email: `nobody-${rec.tag}@example.test` });
    check('71E.9 recovery with no provider: honest "not available", no token', r0.status === 200 && r0.json?.emailDelivery === 'NOT_CONFIGURED'
      && /isn't available yet/.test(r0.json?.message || '') && !JSON.stringify(r0.json).match(/token/i), r0.json);

    stubResendTransport();
    const user = await createParticipantUser(db, rec, 'BORROWER', 'rec');
    const email = (await db.query('SELECT email FROM auth_users WHERE id = $1;', [user.authUserId])).rows[0].email;
    sent.length = 0;
    const r1 = await call(recoveryPost, '/api/v1/auth/recovery', null, { action: 'REQUEST', email });
    const existingSent = sent.length;
    const r2 = await call(recoveryPost, '/api/v1/auth/recovery', null, { action: 'REQUEST', email: `nobody2-${rec.tag}@example.test` });
    check('71E.10 recovery for a real account emails a reset link', existingSent === 1 && /\/reset-password\?token=[0-9a-f]{64}/.test(sent[0]?.body?.text || ''), { existingSent });
    check('71E.11 recovery response never contains the token or link', !JSON.stringify(r1.json).match(/token|reset-password/i), r1.json);
    check('71E.12 same message for existing and unknown accounts (no enumeration)', r1.json?.message === r2.json?.message && sent.length === 1, { a: r1.json?.message, b: r2.json?.message });

    // ---- Source guards ----------------------------------------------------------------------
    const read = (rel: string) => fs.readFileSync(path.join(__dirname, '../../', rel), 'utf8');
    const reg = read('src/app/api/v1/onboarding/register/route.ts');
    const resend = read('src/app/api/v1/onboarding/resend-verification/route.ts');
    check('71E.13 register and resend report emailDelivery and never a blanket "resent successfully"',
      /emailDelivery/.test(reg) && /emailDelivery/.test(resend) && !/Verification link resent successfully/.test(resend));
    check('71E.14 verify-email and reset-password pages exist for the emailed links',
      fs.existsSync(path.join(__dirname, '../../src/app/verify-email/page.tsx')) && fs.existsSync(path.join(__dirname, '../../src/app/reset-password/page.tsx')));
    const staff = read('src/app/api/v1/admin/staff/route.ts');
    check('71E.15 staff password reset emails the link and reports delivery', /sendPasswordResetEmail/.test(staff) && /emailDelivery/.test(staff) && !/recoveryToken:/.test(staff));
  } catch (e: any) {
    errors.push(`71E harness: ${String(e?.stack || e).slice(0, 400)}`);
  } finally {
    (globalThis as any).fetch = realFetch;
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
    try { await disableUatData(db, rec); } catch { /* best effort */ }
  }
  console.log(`\n  Phase 71 email suite: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
