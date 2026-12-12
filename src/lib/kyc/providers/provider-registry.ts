// =============================================================================
// Bankscart Verification Provider Registry & Factory
// Phase 18: Provider Resolution with Fail-Closed Production Guardrails
// =============================================================================

import { isProduction } from '@/config/environment';
import { RegulatoryExecutionGate } from '@/lib/safety/regulatory-gate';
import {
  PANVerificationProvider,
  BankAccountVerificationProvider,
  CKYCProvider,
  DocumentVerificationProvider,
} from './types';
import { SandboxPANProvider } from './sandbox-pan-provider';
import { SandboxBankVerificationProvider } from './sandbox-bank-provider';
import { SandboxCKYCProvider } from './sandbox-ckyc-provider';
import { SandboxDocumentProvider } from './sandbox-document-provider';
import { DeepvuePANProvider, DeepvueBankVerificationProvider } from './deepvue-verification-providers';

/** Phase 70: when the Deepvue pilot is active for the participant, PAN and bank checks run live. */
export interface LiveProviderOptions {
  live?: boolean;
  participantId?: number | null;
  db?: any;
}

export class VerificationProviderRegistry {
  private static panProvider: PANVerificationProvider = new SandboxPANProvider();
  private static bankProvider: BankAccountVerificationProvider = new SandboxBankVerificationProvider();
  private static ckycProvider: CKYCProvider = new SandboxCKYCProvider();
  private static documentProvider: DocumentVerificationProvider = new SandboxDocumentProvider();
  // Injected test providers always win over live selection.
  private static panMocked = false;
  private static bankMocked = false;

  public static getPANProvider(opts: LiveProviderOptions = {}): PANVerificationProvider {
    if (isProduction() && RegulatoryExecutionGate.getEnvironment() === 'production') {
      RegulatoryExecutionGate.assertOperationAllowed('PAN_VERIFICATION');
      throw new Error('LIVE_PAN_PROVIDER_NOT_CONFIGURED: Production PAN provider requires verified credentials.');
    }
    if (opts.live && !this.panMocked) return new DeepvuePANProvider(opts.db, opts.participantId);
    return this.panProvider;
  }

  public static getBankProvider(opts: LiveProviderOptions = {}): BankAccountVerificationProvider {
    if (isProduction() && RegulatoryExecutionGate.getEnvironment() === 'production') {
      throw new Error('LIVE_BANK_PROVIDER_NOT_CONFIGURED: Production penny-drop provider requires verified credentials.');
    }
    if (opts.live && !this.bankMocked) return new DeepvueBankVerificationProvider(opts.participantId);
    return this.bankProvider;
  }

  public static getCKYCProvider(): CKYCProvider {
    if (isProduction() && RegulatoryExecutionGate.getEnvironment() === 'production') {
      RegulatoryExecutionGate.assertOperationAllowed('CKYCR_ACCESS');
      throw new Error('LIVE_CKYC_PROVIDER_NOT_CONFIGURED: Production CERSAI gateway requires verified credentials.');
    }
    return this.ckycProvider;
  }

  public static getDocumentProvider(): DocumentVerificationProvider {
    return this.documentProvider;
  }

  /**
   * For testing: allows injecting custom mock providers
   */
  public static setMockProviders(mocks: {
    pan?: PANVerificationProvider;
    bank?: BankAccountVerificationProvider;
    ckyc?: CKYCProvider;
    document?: DocumentVerificationProvider;
  }): void {
    if (mocks.pan) { this.panProvider = mocks.pan; this.panMocked = true; }
    if (mocks.bank) { this.bankProvider = mocks.bank; this.bankMocked = true; }
    if (mocks.ckyc) this.ckycProvider = mocks.ckyc;
    if (mocks.document) this.documentProvider = mocks.document;
  }

  public static resetDefaults(): void {
    this.panProvider = new SandboxPANProvider();
    this.bankProvider = new SandboxBankVerificationProvider();
    this.ckycProvider = new SandboxCKYCProvider();
    this.documentProvider = new SandboxDocumentProvider();
    this.panMocked = false;
    this.bankMocked = false;
  }
}
