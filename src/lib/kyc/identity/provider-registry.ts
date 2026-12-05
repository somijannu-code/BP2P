// =============================================================================
// Phase 58 (ADR-001): Identity Provider Resolution (fail-closed)
// Sandbox → deterministic synthetic provider. Production → only when the live
// PAN + Aadhaar gates are open AND a licensed provider adapter is configured.
// No live adapter is wired yet, so production always fails closed.
// =============================================================================

import { RegulatoryExecutionGate } from '../../safety/regulatory-gate';
import { SandboxIdentityProvider } from './sandbox-identity-provider';
import { IdentityProvider } from './types';

let override: IdentityProvider | null = null;

/** Test hook: inject a provider (e.g. to simulate outages). Pass null to reset. */
export function setIdentityProviderForTesting(provider: IdentityProvider | null): void {
  override = provider;
}

export function getIdentityProvider(): IdentityProvider {
  if (override) return override;
  const env = RegulatoryExecutionGate.getEnvironment();
  if (env === 'production') {
    RegulatoryExecutionGate.assertOperationAllowed('PAN_VERIFICATION');
    RegulatoryExecutionGate.assertOperationAllowed('AADHAAR_KYC');
    throw new Error(
      'LIVE_IDENTITY_PROVIDER_NOT_CONFIGURED: No licensed PAN / DigiLocker / face-match provider adapter is configured. ' +
        'BLOCKED -- requires provider contracts and legal approval (ADR-001).'
    );
  }
  if (env !== 'sandbox') {
    throw new Error(`IDENTITY_PROVIDER_ENVIRONMENT_UNKNOWN: Refusing to resolve an identity provider in environment '${env}'.`);
  }
  return new SandboxIdentityProvider();
}
