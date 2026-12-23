/**
 * Phase 82 — yes/no configuration readiness for the readiness probe.
 *
 * Returns booleans only. It never returns a value, a length, a prefix or a
 * fingerprint of any setting, so it is safe to show on the public /api/ready.
 */
import { secretReadiness } from '@/lib/security/vault-keys';
import { NotificationProviderService } from '@/lib/notifications/provider';
import { databaseRegion } from '@/lib/infra/data-residency';

export interface ConfigurationReadiness {
  vaultKeysConfigured: boolean;
  emailConfigured: boolean;
  smsConfigured: boolean;
  deepvueConfigured: boolean;
  deepvueOnboardingWorkflowConfigured: boolean;
  schedulerSecretConfigured: boolean;
  sandboxEmailOutboxActive: boolean;
  /** Phase 86 (RBI P2P Directions 2025 para 22(10)). Yes/no only: in India (from the host name, or declared by the
   *  operator when the host name shows no region), positively outside India, and whether it rests on a declaration.
   *  Both of the first two false means it cannot be told (a local database, or no region shown or declared). */
  databaseInIndia: boolean;
  databaseOutsideIndia: boolean;
  databaseRegionDeclaredByOperator: boolean;
}

const present = (v: string | undefined) => typeof v === 'string' && v.trim().length > 0;

export function configurationReadiness(env: NodeJS.ProcessEnv = process.env): ConfigurationReadiness {
  let emailConfigured = false;
  let smsConfigured = false;
  try {
    const s = NotificationProviderService.getProviderStatus();
    emailConfigured = s.email.configured;
    smsConfigured = s.sms.configured;
  } catch {
    /* treated as not configured */
  }
  const vaultKeysConfigured = secretReadiness(env).every((r) => r.configured);
  const deepvueConfigured = present(env.DEEPVUE_CLIENT_ID) && present(env.DEEPVUE_CLIENT_SECRET);
  const residency = databaseRegion(env.DATABASE_URL, env.DATABASE_REGION);
  const cron = (env.CRON_SECRET || '').trim();
  const appEnv = (env.APP_ENV || '').toLowerCase();
  return {
    vaultKeysConfigured,
    emailConfigured,
    smsConfigured,
    deepvueConfigured,
    deepvueOnboardingWorkflowConfigured: deepvueConfigured && present(env.DEEPVUE_ONBOARDING_WORKFLOW_ID),
    schedulerSecretConfigured: cron.length >= 24,
    sandboxEmailOutboxActive:
      !emailConfigured && env.FINANCIAL_ENVIRONMENT === 'sandbox' && appEnv !== 'production' && appEnv !== 'prod',
    databaseInIndia: residency.inIndia === true,
    databaseOutsideIndia: residency.inIndia === false,
    databaseRegionDeclaredByOperator: residency.basis === 'DECLARED',
  };
}
