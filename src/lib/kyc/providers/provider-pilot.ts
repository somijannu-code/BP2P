// =============================================================================
// Real-KYC-provider pilot guard (Phase 65).
// A real provider (Deepvue — no sandbox; or Digio — UNVERIFIED adapter, sandbox host by default)
// may be called ONLY when ALL hold:
//   KYC_PROVIDER=deepvue|digio · APP_ENV development|staging (never production) ·
//   FINANCIAL_ENVIRONMENT=sandbox · PROVIDER_PILOT_ACK=internal-testers-only ·
//   credentials present · the participant's email domain is in PROVIDER_PILOT_EMAIL_DOMAINS
//   (or, by explicit owner decision, PROVIDER_PILOT_ACK=all-participants-live-kyc + PROVIDER_PILOT_EMAIL_DOMAINS=*).
// Everyone else gets the deterministic sandbox provider. Production uses the LIVE_* gates
// (RBI registration, maker-checker approvals) — never this pilot path.
// =============================================================================

export type PilotProvider = 'deepvue' | 'digio';

export interface PilotDecision {
  allowed: boolean;
  reason: string;
  /** Which real provider the pilot selected (only when allowed). */
  provider?: PilotProvider;
}

const CREDENTIALS: Record<PilotProvider, [string, string, string]> = {
  deepvue: ['DEEPVUE_CLIENT_ID', 'DEEPVUE_CLIENT_SECRET', 'Deepvue'],
  digio: ['DIGIO_CLIENT_ID', 'DIGIO_CLIENT_SECRET', 'Digio'],
};

export function evaluateKycProviderPilot(env: NodeJS.ProcessEnv, participantEmail?: string | null): PilotDecision {
  const v = (k: string) => (env[k] || '').trim();
  const provider = v('KYC_PROVIDER').toLowerCase();
  if (provider !== 'deepvue' && provider !== 'digio') return { allowed: false, reason: 'KYC_PROVIDER is not deepvue or digio' };
  const app = v('APP_ENV').toLowerCase();
  if (app !== 'development' && app !== 'staging') return { allowed: false, reason: 'pilot runs only in development or staging' };
  if (v('FINANCIAL_ENVIRONMENT').toLowerCase() !== 'sandbox') return { allowed: false, reason: 'FINANCIAL_ENVIRONMENT must be sandbox' };
  const ack = v('PROVIDER_PILOT_ACK');
  if (ack !== 'internal-testers-only' && ack !== 'all-participants-live-kyc') {
    return { allowed: false, reason: 'PROVIDER_PILOT_ACK=internal-testers-only (or all-participants-live-kyc) is required' };
  }
  const [idKey, secretKey, label] = CREDENTIALS[provider];
  if (!v(idKey) || !v(secretKey)) return { allowed: false, reason: `${label} credentials are not configured` };
  // Owner decision (11 Dec 2026): live identity checks for every participant. Requires BOTH the explicit
  // ack value and PROVIDER_PILOT_EMAIL_DOMAINS="*". Financial operations stay sandbox (checked above).
  if (ack === 'all-participants-live-kyc') {
    if (v('PROVIDER_PILOT_EMAIL_DOMAINS') !== '*') return { allowed: false, reason: 'all-participants-live-kyc requires PROVIDER_PILOT_EMAIL_DOMAINS=*' };
    return { allowed: true, reason: 'live identity checks enabled for all participants', provider };
  }
  const domains = v('PROVIDER_PILOT_EMAIL_DOMAINS').toLowerCase().split(',').map((d) => d.trim()).filter((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d));
  if (domains.length === 0) return { allowed: false, reason: 'PROVIDER_PILOT_EMAIL_DOMAINS is empty' };
  const email = (participantEmail || '').trim().toLowerCase();
  const at = email.lastIndexOf('@');
  const domain = at > 0 ? email.slice(at + 1) : '';
  if (!domain || !domains.includes(domain)) return { allowed: false, reason: 'participant is not an internal pilot tester' };
  return { allowed: true, reason: 'internal pilot tester', provider };
}
