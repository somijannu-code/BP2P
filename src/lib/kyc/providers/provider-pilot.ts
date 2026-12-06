// =============================================================================
// Real-KYC-provider pilot guard (Phase 65).
// A real provider (currently Deepvue, which has no sandbox) may be called ONLY when ALL hold:
//   KYC_PROVIDER=deepvue · APP_ENV development|staging (never production) ·
//   FINANCIAL_ENVIRONMENT=sandbox · PROVIDER_PILOT_ACK=internal-testers-only ·
//   credentials present · the participant's email domain is in PROVIDER_PILOT_EMAIL_DOMAINS.
// Everyone else gets the deterministic sandbox provider. Production uses the LIVE_* gates
// (RBI registration, maker-checker approvals) — never this pilot path.
// =============================================================================

export interface PilotDecision {
  allowed: boolean;
  reason: string;
}

export function evaluateKycProviderPilot(env: NodeJS.ProcessEnv, participantEmail?: string | null): PilotDecision {
  const v = (k: string) => (env[k] || '').trim();
  if (v('KYC_PROVIDER').toLowerCase() !== 'deepvue') return { allowed: false, reason: 'KYC_PROVIDER is not deepvue' };
  const app = v('APP_ENV').toLowerCase();
  if (app !== 'development' && app !== 'staging') return { allowed: false, reason: 'pilot runs only in development or staging' };
  if (v('FINANCIAL_ENVIRONMENT').toLowerCase() !== 'sandbox') return { allowed: false, reason: 'FINANCIAL_ENVIRONMENT must be sandbox' };
  if (v('PROVIDER_PILOT_ACK') !== 'internal-testers-only') return { allowed: false, reason: 'PROVIDER_PILOT_ACK=internal-testers-only is required' };
  if (!v('DEEPVUE_CLIENT_ID') || !v('DEEPVUE_CLIENT_SECRET')) return { allowed: false, reason: 'Deepvue credentials are not configured' };
  const domains = v('PROVIDER_PILOT_EMAIL_DOMAINS').toLowerCase().split(',').map((d) => d.trim()).filter((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d));
  if (domains.length === 0) return { allowed: false, reason: 'PROVIDER_PILOT_EMAIL_DOMAINS is empty' };
  const email = (participantEmail || '').trim().toLowerCase();
  const at = email.lastIndexOf('@');
  const domain = at > 0 ? email.slice(at + 1) : '';
  if (!domain || !domains.includes(domain)) return { allowed: false, reason: 'participant is not an internal pilot tester' };
  return { allowed: true, reason: 'internal pilot tester' };
}
