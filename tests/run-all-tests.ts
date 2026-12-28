// =============================================================================
// Phase 5 Master Automated Test Suite Runner
// Aggregates: Money math, PostgreSQL schema, double-entry ledger, P2P subledger,
// idempotency guards, security/crypto, Fineract client, origination, underwriting,
// marketplace, financial execution gate, trustee escrow, eSign, repayments, and Fineract sync
// =============================================================================

import { runMoneyTests } from './financial/money.test';
import { runSchemaTests } from './database/schema.test';
import { runLedgerTests } from './financial/ledger.test';
import { runSubledgerTests } from './financial/subledger.test';
import { runIdempotencyTests } from './infra/idempotency.test';
import { runSecurityTests } from './database/security.test';
import { runFineractClientTests } from './fineract/client.test';
import { runBorrowerApplicationTests } from './borrower/application.test';
import { runUnderwritingTests } from './underwriting/engine.test';
import { runPricingTests } from './pricing/pricing.test';
import { runMarketplaceTests } from './marketplace/marketplace.test';
import { runSyntheticWorkflowTests } from './e2e/synthetic-workflow.test';
import { runExecutionGateTests } from './safety/execution-gate.test';
import { runEscrowTests } from './escrow/escrow.test';
import { runESignTests } from './esign/esign.test';
import { runRepaymentTests } from './repayment/repayment.test';
import { runFineractSyncTests } from './fineract/sync.test';
import { runServicingLifecycleTests } from './servicing/lifecycle.test';
import { runServicingAllocationTests } from './servicing/allocation.test';
import { runServicingDelinquencyTests } from './servicing/delinquency.test';
import { runServicingCollectionsTests } from './servicing/collections.test';
import { runServicingSettlementTests } from './servicing/settlement.test';
import { runServicingE2ETests } from './servicing/e2e-workflow.test';
import { runPhase61RemediationTests } from './phase6-1-remediation.test';
import { runPhase7Tests } from './phase7-onboarding-and-compliance.test';
import { runPhase71RemediationTests } from './phase7.1-regulatory-remediation.test';
import { runPhase72EvidenceAuditTests } from './phase7.2-evidence-verification.test';
import { runPhase721VerificationTests } from './phase7.2.1-independent-verification.test';
import { runPhase722DpdpConsentTests } from './phase7.2.2-dpdp-consent-correction.test';
import { runPhase723LegalBasisErasureTests } from './phase7.2.3-legal-basis-erasure.test';
import { runPhase724RegulatoryReferenceCorrectionsTests } from './phase7.2.4-regulatory-reference-corrections.test';
import { runPhase8EndToEndIntegrationTests } from './phase8-end-to-end-integration.test';
import { runPhase811RbiParagraphMappingTests } from './phase8.1.1-rbi-paragraph-mapping.test';
import { runSecurityAuthorizationTests } from './phase9-security-and-authorization.test';
import { runFinancialConcurrencyTests } from './phase9-financial-integrity-concurrency.test';
import { runResilienceTests } from './phase9-resilience-and-failure.test';
import { runProviderSimulatorTests } from './phase10-provider-simulators.test';
import { runReleaseGateVerificationTests } from './phase10-release-gates.test';
import { runOperationalAcceptanceTests } from './phase10-operational-acceptance.test';
import { runNofAndCorGateVerificationTests } from './phase10.1-nof-cor-gates.test';
import { runPhase11RetailMarketplaceTests } from './phase11-retail-marketplace.test';
import { runPhase11_1Tests } from './phase11.1-exposure-consent-regulatory.test';
import { runPhase11_1_1Tests } from './phase11.1.1-consent-identity-concurrency.test';
import { runPhase11_1_2Tests } from './phase11.1.2-independent-verification.test';
import { runPhase12_1Tests } from './phase-12.1/authorization-isolation.test';
import { runPhase12_1_1Tests } from './phase-12.1.1/adversarial-authentication.test';
import { runPhase12_1_1DefectTests } from './phase-12.1.1/defect-verification.test';
import { runPhase13AuthSecurityTests } from './phase-13/staging-auth-and-security.test';
import { runPhase15SecurityTests } from './phase-15/security-blocker-remediation.test';
import { runPhase15_2SettlementTests } from './phase-15.2/settlement-financial-integrity.test';
import { runPhase15_2_1SettlementVerificationTests } from './phase-15.2.1/independent-settlement-verification.test';
import { runPhase15_2_2FinancialClosureGateTests } from './phase-15.2.2/postgresql-financial-closure-gate.test';
import { runPhase15_2_3FinancialExceptionResolutionTests } from './phase-15.2.3/financial-exception-resolution.test';
import { runPhase16BrandingFoundationTests } from './phase-16/branding-and-environment-foundation.test';
import { runPhase17OnboardingFoundationTests } from './phase-17/identity-role-onboarding-foundation.test';
import { runPhase17_1IndependentVerificationTests } from './phase-17.1/independent-onboarding-verification.test';
import { runPhase18KycBankVerificationFoundationTests } from './phase-18/kyc-bank-verification-foundation.test';
import { runPhase18_1IndependentSecurityAuditTests } from './phase-18.1/independent-security-privacy-verification-audit.test';
import { runPhase18_2FinalVerificationTests } from './phase-18.2/final-security-migration-postgresql-verification.test';
import { runPhase19UnderwritingRuleEngineTests } from './phase-19/borrower-underwriting-rule-engine.test';
import { runPhase19BorrowerPortalModernizationTests } from './phase-19/borrower-portal-modernization.test';
import { runPhase19_1SecurityVerificationTests } from './phase-19/phase-19-1-security-verification.test';
import { runPhase191UnderwritingIntegrityAuditTests } from './phase-19.1/underwriting-integrity-audit-remediation.test';
import { runPhase192FinalVerificationTests } from './phase-19.2/final-underwriting-verification.test';
import { runPhase1921StatutoryCapClosureTests } from './phase-19.2.1/statutory-cap-failsafe-closure.test';
import { runPhase1922RegulatoryCitationTests } from './phase-19.2.2/regulatory-citation-correction.test';
import { runPhase20BorrowerLoanRequestTests } from './phase-20/borrower-loan-request-lifecycle.test';
import { runPhase20LenderPortalTests } from './phase-20/phase-20-lender-portal-modernization.test';
import { runPhase201LoanRequestIntegrityAuditTests } from './phase-20.1/loan-request-integrity-audit.test';
import { runPhase2011AggregateExposureFinalVerificationTests } from './phase-20.1.1/aggregate-exposure-final-verification.test';
import { runPhase21MarketplaceOpportunityDiscoveryTests } from './phase-21/marketplace-listing-opportunity-discovery.test';
import { runPhase211MarketplaceIntegrityTests } from './phase-21.1/marketplace-integrity-final-verification.test';
import { runPhase22LenderCommitmentWorkflowTests } from './phase-22/lender-commitment-workflow.test';
import { runPhase22_1CommitmentIntegrityAuditTests } from './phase-22.1/commitment-integrity-audit.test';
import { runPhase22_1_1FinalIntegrityEvidenceClosureTests } from './phase-22.1.1/final-integrity-evidence-closure.test';
import { runPhase23CommitmentAggregationReadinessTests } from './phase-23/commitment-aggregation-readiness.test';
import { runPhase23_1RegulatoryEvidenceClosureTests } from './phase-23.1/regulatory-evidence-closure.test';
import { runPhase23_1_1FinalRegulatoryClassificationClosureTests } from './phase-23.1.1/final-regulatory-classification-closure.test';
import { runPhase24ParticipantDueDiligenceTests } from './phase-24/participant-due-diligence-eligibility.test';
import { runPhase24_1AuditImmutabilityPolicyProvenanceTests } from './phase-24.1/audit-immutability-policy-provenance.test';
import { runPhase25LoanAgreementPreDisbursementTests } from './phase-25/loan-agreement-pre-disbursement.test';
import { runPhase25_1AgreementLifecycleConcurrencyClosureTests } from './phase-25.1/agreement-lifecycle-concurrency-closure.test';
import { runPhase26RepaymentServicingDelinquencyTests } from './phase-26/repayment-schedule-servicing-delinquency.test';
import { runPhase21AdminPortalTests } from './phase-21-admin-portal/phase-21-admin-portal.test';
import { runPhase24PrivacyGovernanceTests } from './phase-24-privacy/dpdp-privacy-and-retention.test';
import { runPhase25DurableEvidenceTests } from './phase-25-evidence/durable-servicing-evidence.test';
import { runPhase26InfraHardeningTests } from './phase-26-infra/infra-hardening-and-https.test';
import { runPhase27CutoverReadinessTests } from './phase-27-cutover/cutover-and-rotation.test';
import { runPhase28RedisAndBackupTests } from './phase-28-redis-backup/redis-and-backup-hardening.test';
import { runPhase29ActivationRecoveryTests } from './phase-29-activation-recovery/activation-and-recovery.test';
import { runPhase32ReadinessLatencyTests } from './phase-32-readiness/readiness-latency-and-gates.test';
import { runPhase33ProdInfraTests } from './phase-33-prod-migration/prod-infra-separation.test';
import { runPhase34ReadinessTests } from './phase-34-readiness/grievance-ticket-uniqueness.test';
import { runPhase37HandoffTests } from './phase-37-handoff/owner-input-preflight.test';
import { runPhase56ProductionFoundationTests } from './phase56/production-foundation.test';
import { runPhase56_1IndependentVerificationTests } from './phase56.1/independent-verification.test';
import { runPhase57CiAndLegacyDecommissionTests } from './phase-57/ci-and-legacy-decommission.test';
import { runPhase57PortalRoutingAndLoginTests } from './phase-57/portal-routing-and-login.test';
import { runPhase58IdentityVerificationTests } from './phase-58/identity-verification.test';
import { runPhase58KycUiAndPanConsolidationTests } from './phase-58/kyc-ui-and-pan-consolidation.test';
import { runPhase59CommitmentUatTests } from './phase-59/commitment-uat.test';
import { runPhase60AgreementUatTests } from './phase-60/agreement-uat.test';
import { runPhase61ServicingUatTests } from './phase-61/servicing-uat.test';
import { runPhase62Tests } from './phase-62/registration-and-prototype-retirement.test';
import { runPhase63Tests } from './phase-63/security-hardening.test';
import { runPhase64DailyJobTests } from './phase-64/daily-delinquency-job.test';
import { runPhase64PreflightTests } from './phase-64/staging-preflight.test';
import { runPhase65ProviderTests } from './phase-65/provider-layer-and-deepvue.test';
import { runPhase65DisbursementLockTests } from './phase-65/disbursement-live-lock.test';
import { runPhase65LenderPayinTests } from './phase-65/lender-payin.test';
import { runPhase65DisbursementCancelTests } from './phase-65/disbursement-cancel.test';
import { runPhase65DisbursementDeskTests } from './phase-65/disbursement-desk.test';
import { runPhase65EscrowLedgerTests } from './phase-65/escrow-ledger.test';
import { runPhase65EscrowReconciliationTests } from './phase-65/escrow-reconciliation.test';
import { runPhase65UnknownTransferSafetyTests } from './phase-65/unknown-transfer-safety.test';
import { runPhase65BorrowerCollectionsTests } from './phase-65/borrower-collections.test';
import { runPhase65RepaymentUiApiTests } from './phase-65/repayment-ui-apis.test';
import { runPhase65OpsScreensTests } from './phase-65/ops-screens.test';
import { runPhase65PartialAndPayoffTests } from './phase-65/partial-and-payoff.test';
import { runPhase65NotificationPreferencesTests } from './phase-65/notification-preferences.test';
import { runPhase65BorrowerDisclosureTests } from './phase-65/borrower-disclosure.test';
import { runPhase65StaffDisplayNameTests } from './phase-65/staff-display-names.test';
import { runPhase65BorrowerDeclarationTests } from './phase-65/borrower-declarations.test';
import { runPhase65DigioAdapterTests } from './phase-65/digio-adapter.test';
import { runPhase65DisclosureConsentTests } from './phase-65/disclosure-consent.test';
import { runPhase65NoFabricatedScoreTests } from './phase-65/no-fabricated-scores.test';
import { runPhase65FinancialProfileSaveTests } from './phase-65/financial-profile-save.test';
import { runPhase65ServerFixesTests } from './phase-65/server-fixes.test';
import { runPhase65DeepvueBillingRetryTests } from './phase-65/deepvue-billing-retry.test';
import { runPhase65DeepvuePanAndPilotTests } from './phase-65/deepvue-pan-and-pilot-routing.test';
import { runPhase66UxErrorHelperTests } from './phase-66/ux-error-helpers.test';
import { runPhase67DeviceIntelligenceTests } from './phase-67/device-intelligence.test';
import { runPhase68IdentityWorkflowTests } from './phase-68/identity-workflow.test';
import { runPhase69ConsentAndApplyTests } from './phase-69/consent-and-apply-flow.test';
import { runPhase70BorrowerScreensTests } from './phase-70/borrower-screens.test';
import { runPhase70EndOfLoanTests } from './phase-70/end-of-loan.test';
import { runPhase70JourneyTests } from './phase-70/journey-after-funding.test';
import { runPhase70LiveIdentityTests } from './phase-70/live-identity-checks.test';
import { runPhase70NotesAccessTests } from './phase-70/notes-and-access.test';
import { runPhase71EmailTests } from './phase-71/email-delivery.test';
import { runPhase71NoInventedValuesTests } from './phase-71/no-invented-values.test';
import { runPhase71RatesLabelsTests } from './phase-71/rates-and-labels.test';
import { runPhase71JourneyFixTests } from './phase-71/journey-fixes.test';
import { runPhase72IdentityTests } from './phase-72/digilocker-selfie.test';
import { runPhase72LeftoversTests } from './phase-72/leftovers.test';
import { runPhase72OpsTests } from './phase-72/ops-plumbing.test';
import { runPhase73NotificationTests } from './phase-73/notifications.test';
import { runPhase73BorrowerTests } from './phase-73/borrower-kfs-cooling-off.test';
import { runPhase73LenderTests } from './phase-73/lender-and-performance.test';
import { runPhase73SettlementTests } from './phase-73/cooling-off-settlement-and-reminders.test';
import { runPhase74PolishTests } from './phase-74/polish.test';
import { runPhase74FundingTests } from './phase-74/funding-window-emi-day.test';
import { runPhase74HelpTests } from './phase-74/help-snapshots-writeoff.test';
import { runPhase75OpsTests } from './phase-75/extension-recovery-t1.test';
import { runPhase75HindiTests } from './phase-75/hindi.test';
import { runPhase76Tests } from './phase-76/statement-and-format.test';
import { runPhase77RouteAuthTests } from './phase-77/route-auth-matrix.test';
import { runPhase78SecurityTests } from './phase-78/security-config.test';
import { runPhase78BorrowerTests } from './phase-78/borrower-fixes.test';
import { runPhase78LenderTests } from './phase-78/lender-fixes.test';
import { runPhase79StaffTests } from './phase-79/staff-screens.test';
import { runPhase79ModuleTests } from './phase-79/modules-and-routes.test';
import { runPhase79DocumentTests } from './phase-79/documents.test';
import { runLargestRemainderPropertyTestSuite } from './phase-26/largest-remainder-property.test';
import { runPhase80WorkflowKycTests } from './phase-80/workflow-kyc.test';
import { runPhase81IdentityPolicyTests } from './phase-81/identity-policy.test';
import { runPhase82StaffTests } from './phase-82/staff-screens-2.test';
import { runPhase82OpsTests } from './phase-82/ops.test';
import { runPhase82OnboardingTests } from './phase-82/onboarding-journey.test';
import { runPhase97ListAndRiskTests } from './phase-97/home-ministry-list-and-risk.test';
import { runPhase98NamesAndTasksTests } from './phase-98/names-search-and-tasks.test';
import { runPhase100Tests } from './phase-100/details-sms-backups.test';
import { runPhase98ReviewTests } from './phase-98/review-findings.test';
import { runPhase83Tests } from './phase-83/public-site-ssl-scheduler.test';
import { runPhase84Tests } from './phase-84/security-saved-searches.test';
import { runPhase85OperationalFixesTests } from './phase-85/operational-fixes.test';
import { runPhase86DataResidencyTests } from './phase-86/data-residency.test';
import { runPhase87BcpRegisterTests } from './phase-87/bcp-register.test';
import { loadSyntheticSanctionsLists } from '../scripts/uat/synthetic-sanctions';
import { PostgresConnectionManager } from '../src/db/client';
import { runPhase93OngoingChecksTests } from './phase-93/ongoing-checks-and-registers.test';
import { runPhase91CaseTests } from './phase-91/complaints-payment-help-nominee.test';
import { runPhase88QuarterlyReturnTests } from './phase-88/quarterly-return.test';
import { runPhase92StaffAccessTests } from './phase-92/staff-access-and-blocks.test';
import { runPhase89AuditDefectTests } from './phase-89/audit-defects-closure.test';
import { runPhase89BContactChangeTests } from './phase-89/contact-changes.test';
import { runPhase90IncomeCheckTests } from './phase-90/income-checks.test';
import { runPhase90CreditQualityTests } from './phase-90/credit-quality.test';
import { runPhase95StaffListsTests } from './phase-95/staff-lists-search-follow-ups.test';
import { runPhase94PublicPagesTests } from './phase-94/public-pages.test';
import { runPhase94WebPushTests } from './phase-94/web-push.test';
import { runPhase94CustomerToolsTests } from './phase-94/customer-tools.test';
import { runPhase96IntegrationTests } from './phase-96/integration.test';
import { runPhase90IncomeAndDocViewerTests } from './phase-90/income-verification-and-doc-viewer.test';
import { runPhase92DeepCheckAndThreadsTests } from './phase-92/grievance-threads-and-deepcheck.test';
import { runPhase93AlertsExportsHardeningTests } from './phase-93/alerts-grievance-hardening-and-exports.test';
import { runPhase94HardeningHygieneTests } from './phase-94/throttling-logging-and-hygiene.test';
import { runPhase95BoundariesPaiseHeadersTests } from './phase-95/boundaries-paise-and-headers.test';
import { runPhase96MfaRecoveryAndDynamicTests } from './phase-96/mfa-recovery-and-force-dynamic.test';
import { runPhase98GrievanceAttachmentTests } from './phase-98/grievance-attachments.test';
import { runReturnsHelperTests } from './unit/returns-helper.test';
import { runSandboxTestAccountTests } from './phase-65/sandbox-test-accounts.test';

async function main() {
  process.env.APP_ENV = 'test';
  (process.env as any).NODE_ENV = 'test';

  console.log('=============================================================================');
  console.log('P2P LENDING PLATFORM MASTER AUTOMATED TEST SUITE (PHASES 3 TO 12.1 — STAGING UAT)');
  console.log('=============================================================================');

  const startTime = Date.now();
  let totalPassed = 0;
  let totalFailed = 0;
  const allErrors: string[] = [];

  const suites = [
    { name: 'Financial Precision & Money Model', fn: runMoneyTests },
    { name: 'Database Schema & Migrations (001-006)', fn: runSchemaTests },
    { name: 'Double-Entry Financial Ledger', fn: runLedgerTests },
    { name: 'P2P Participant Subledger', fn: runSubledgerTests },
    { name: 'Idempotency & Transactional Outbox', fn: runIdempotencyTests },
    { name: 'Database Security & Aadhaar Masking', fn: runSecurityTests },
    { name: 'Apache Fineract REST Client Contract', fn: runFineractClientTests },
    { name: 'Borrower Loan Origination & Drafts', fn: runBorrowerApplicationTests },
    { name: 'Credit Assessment & Underwriting Rule Engine', fn: runUnderwritingTests },
    { name: 'Loan Pricing & KFS Disclosures', fn: runPricingTests },
    { name: 'Manual P2P Marketplace & Explicit Consent (Model A)', fn: runMarketplaceTests },
    { name: 'End-to-End Synthetic Workflow (Model A Origination to Funding)', fn: runSyntheticWorkflowTests },
    { name: 'Central Financial Execution Gate & Fail-Closed Safety', fn: runExecutionGateTests },
    { name: 'Trustee Escrow Infrastructure & 3-Way Daily Reconciliation', fn: runEscrowTests },
    { name: 'Digital Loan Agreements & NeSL eSign', fn: runESignTests },
    { name: 'Repayment Collections, Mandates & Payment Webhooks', fn: runRepaymentTests },
    { name: 'Apache Fineract Synchronization & GL Trial Balance', fn: runFineractSyncTests },
    { name: 'Loan Servicing Lifecycle & State Machine', fn: runServicingLifecycleTests },
    { name: 'Repayment Allocation & Waterfall Engine', fn: runServicingAllocationTests },
    { name: 'Delinquency Engine & DPD Tracking', fn: runServicingDelinquencyTests },
    { name: 'Fair Practices Collections & PTP Management', fn: runServicingCollectionsTests },
    { name: 'Loan Settlement, Prepayment Payoff & Closure Certification', fn: runServicingSettlementTests },
    { name: '18-Step End-to-End Synthetic Loan Servicing Workflow', fn: runServicingE2ETests },
    { name: 'Phase 6.1 Independent Verification & Remediation', fn: runPhase61RemediationTests },
    { name: 'Phase 7 Customer Onboarding, KYC/AML & Compliance', fn: runPhase7Tests },
    { name: 'Phase 7.1 Regulatory Accuracy & Compliance Remediation', fn: runPhase71RemediationTests },
    { name: 'Phase 7.2 Independent Evidence Verification & Audit', fn: runPhase72EvidenceAuditTests },
    { name: 'Phase 7.2.1 Final Independent Verification & Security Evidence', fn: runPhase721VerificationTests },
    { name: 'Phase 7.2.2 DPDP Consent Legal Correction & Regulatory Accuracy', fn: runPhase722DpdpConsentTests },
    { name: 'Phase 7.2.3 Consent Purpose Legal-Basis Audit & Erasure Accuracy', fn: runPhase723LegalBasisErasureTests },
    { name: 'Phase 7.2.4 Regulatory Reference Corrections & Entity Applicability', fn: runPhase724RegulatoryReferenceCorrectionsTests },
    { name: 'Phase 8 End-to-End Platform Integration & Workflow Validation', fn: runPhase8EndToEndIntegrationTests },
    { name: 'Phase 8.1.1 Final RBI Paragraph Mapping Correction', fn: runPhase811RbiParagraphMappingTests },
    { name: 'Phase 9 Security, RBAC & Authorization Hardening', fn: runSecurityAuthorizationTests },
    { name: 'Phase 9 Financial Integrity, Double-Entry & Concurrency', fn: runFinancialConcurrencyTests },
    { name: 'Phase 9 Resilience, Fault Tolerance & Failure Recovery', fn: runResilienceTests },
    { name: 'Phase 10 Provider Simulator Contracts', fn: runProviderSimulatorTests },
    { name: 'Phase 10 Regulatory & Financial Release Gates', fn: runReleaseGateVerificationTests },
    { name: 'Phase 10 Operational Acceptance & Chaos Resilience', fn: runOperationalAcceptanceTests },
    { name: 'Phase 10.1 NOF (Para 13) & CoR (Para 12) Release Gates', fn: runNofAndCorGateVerificationTests },
    { name: 'Phase 11 Retail P2P Marketplace Product Tests', fn: runPhase11RetailMarketplaceTests },
    { name: 'Phase 11.1 Financial Exposure, Consent & Regulatory Corrections', fn: runPhase11_1Tests },
    { name: 'Phase 11.1.1 Final Consent, Identity & Concurrency Hardening', fn: runPhase11_1_1Tests },
    { name: 'Phase 11.1.2 Final Independent Verification & Migration Safety', fn: runPhase11_1_2Tests },
    { name: 'Phase 12.1 Authorization, Ownership Isolation & Security Evidence', fn: runPhase12_1Tests },
    { name: 'Phase 12.1.1 Adversarial Authentication & Server Identity', fn: runPhase12_1_1Tests },
    { name: 'Phase 12.1.1 Original Defect Traceability Verification', fn: runPhase12_1_1DefectTests },
    { name: 'Phase 13 Staging Auth, CSRF, Persona-Switch Lockdown & Health Security', fn: runPhase13AuthSecurityTests },
    { name: 'Phase 15 Security Blocker Verification & Remediation', fn: runPhase15SecurityTests },
    { name: 'Phase 15.2 Settlement Financial Integrity Remediation', fn: runPhase15_2SettlementTests },
    { name: 'Phase 15.2.1 Independent Settlement Financial Integrity Verification', fn: runPhase15_2_1SettlementVerificationTests },
    { name: 'Phase 15.2.2 PostgreSQL & Financial Closure Gate Verification', fn: runPhase15_2_2FinancialClosureGateTests },
    { name: 'Phase 15.2.3 Financial Exception Resolution & Final Closure Audit', fn: runPhase15_2_3FinancialExceptionResolutionTests },
    { name: 'Phase 16 Bankscart Branding & Environment Foundation', fn: runPhase16BrandingFoundationTests },
    { name: 'Phase 17 Bankscart Identity, Role Selection & Onboarding Foundation', fn: runPhase17OnboardingFoundationTests },
    { name: 'Phase 17.1 Independent Onboarding Security & Integration Verification', fn: runPhase17_1IndependentVerificationTests },
    { name: 'Phase 18 Bankscart KYC, Identity & Bank Verification Foundation', fn: runPhase18KycBankVerificationFoundationTests },
    { name: 'Phase 18.1 Independent Security, Privacy & Verification Integrity Audit', fn: runPhase18_1IndependentSecurityAuditTests },
    { name: 'Phase 18.2 Final Security Evidence, Migration & PostgreSQL Verification', fn: runPhase18_2FinalVerificationTests },
    { name: 'Phase 19 Borrower Underwriting, Credit Assessment & Rule Engine Foundation', fn: runPhase19UnderwritingRuleEngineTests },
    { name: 'Phase 19 Complete Borrower Portal Modernization & Implementation', fn: runPhase19BorrowerPortalModernizationTests },
    { name: 'Phase 19.1 Borrower Portal Security, Integration & Evidence Verification', fn: runPhase19_1SecurityVerificationTests },
    { name: 'Phase 19.1 Underwriting Integrity, Regulatory Boundary & Fairness Audit', fn: runPhase191UnderwritingIntegrityAuditTests },
    { name: 'Phase 19.2 Final Independent Verification & Underwriting Release Gate', fn: runPhase192FinalVerificationTests },
    { name: 'Phase 19.2.1 Statutory Cap Fail-Safe, Missing-Data Integrity & Closure Gate', fn: runPhase1921StatutoryCapClosureTests },
    { name: 'Phase 19.2.2 Regulatory Citation Correction & Official RBI Mapping Gate', fn: runPhase1922RegulatoryCitationTests },
    { name: 'Phase 20 Borrower Loan Request & Application Lifecycle Foundation', fn: runPhase20BorrowerLoanRequestTests },
    { name: 'Phase 20 Lender Portal Modernization & Security Verification', fn: runPhase20LenderPortalTests },
    { name: 'Phase 20.1 Loan Request Integrity, Regulatory Boundary & Closure Audit', fn: runPhase201LoanRequestIntegrityAuditTests },
    { name: 'Phase 20.1.1 Final Aggregate Exposure Concurrency & Double-Counting Verification', fn: runPhase2011AggregateExposureFinalVerificationTests },
    { name: 'Phase 21 Marketplace Listing & Opportunity Discovery Foundation', fn: runPhase21MarketplaceOpportunityDiscoveryTests },
    { name: 'Phase 21.1 Independent Marketplace Integrity & Scope Audit', fn: runPhase211MarketplaceIntegrityTests },
    { name: 'Phase 22 Lender Commitment & Individual Investment Workflow Foundation', fn: runPhase22LenderCommitmentWorkflowTests },
    { name: 'Phase 22.1 Independent Commitment Integrity, Concurrency & CA Certification Audit', fn: runPhase22_1CommitmentIntegrityAuditTests },
    { name: 'Phase 22.1.1 Final Consent Integrity, PostgreSQL Concurrency, CA Evidence & Closure', fn: runPhase22_1_1FinalIntegrityEvidenceClosureTests },
    { name: 'Phase 23 Commitment Aggregation, Loan Formation Readiness & Dual Control', fn: runPhase23CommitmentAggregationReadinessTests },
    { name: 'Phase 23.1 Regulatory Correction, Independent Verification & Evidence Closure', fn: runPhase23_1RegulatoryEvidenceClosureTests },
    { name: 'Phase 23.1.1 Final Regulatory Classification & Evidence Closure', fn: runPhase23_1_1FinalRegulatoryClassificationClosureTests },
    { name: 'Phase 24 Participant Due Diligence, KYC & Eligibility Enforcement', fn: runPhase24ParticipantDueDiligenceTests },
    { name: 'Phase 24.1 Eligibility Audit Immutability & Board Policy Provenance', fn: runPhase24_1AuditImmutabilityPolicyProvenanceTests },
    { name: 'Phase 25 Loan Agreement Generation & Pre-Disbursement Readiness', fn: runPhase25LoanAgreementPreDisbursementTests },
    { name: 'Phase 25.1 Agreement Lifecycle, Acceptance Integrity & Concurrency Closure', fn: runPhase25_1AgreementLifecycleConcurrencyClosureTests },
    { name: 'Phase 26 Repayment Schedule Management, Loan Servicing & Delinquency Tracking', fn: runPhase26RepaymentServicingDelinquencyTests },
    { name: 'Phase 21 Admin, Operations & Compliance Portal Security & RBAC', fn: runPhase21AdminPortalTests },
    { name: 'Phase 24 DPDP Privacy, DSAR & PMLA Retention Governance', fn: runPhase24PrivacyGovernanceTests },
    { name: 'Phase 25 Durable Encrypted Servicing Evidence Storage', fn: runPhase25DurableEvidenceTests },
    { name: 'Phase 26 Infrastructure Hardening & HTTPS Readiness', fn: runPhase26InfraHardeningTests },
    { name: 'Phase 27 Domain Cutover & Credential Rotation Readiness', fn: runPhase27CutoverReadinessTests },
    { name: 'Phase 28 Redis Coordination & Encrypted Backup/Restore Hardening', fn: runPhase28RedisAndBackupTests },
    { name: 'Phase 29 Operational Recovery & Dependency Activation Readiness', fn: runPhase29ActivationRecoveryTests },
    { name: 'Phase 32 Readiness Bounded Retry & Fail-Closed Diagnostics', fn: runPhase32ReadinessLatencyTests },
    { name: 'Phase 33 Production Infrastructure Separation & Financial Gate', fn: runPhase33ProdInfraTests },
    { name: 'Phase 34 Grievance Ticket Uniqueness & Env Secret-Safety', fn: runPhase34ReadinessTests },
    { name: 'Phase 37 Secure Owner-Input Handoff Preflight', fn: runPhase37HandoffTests },
    { name: 'Phase 56 Production Foundation (DR, Redaction, SLO, Evidence, UAT Tiers)', fn: runPhase56ProductionFoundationTests },
    { name: 'Phase 56.1 Independent Verification (Adversarial Redaction, SLO Recovery, 21-Cat Evidence)', fn: runPhase56_1IndependentVerificationTests },
    { name: 'Phase 57 CI Workflow Integrity & Legacy Prototype Route Decommissioning', fn: runPhase57CiAndLegacyDecommissionTests },
    { name: 'Phase 57.3 Session-Aware Routing, Sign-In & Open-Redirect Protection', fn: runPhase57PortalRoutingAndLoginTests },
    { name: 'Phase 58 KYC Identity from PAN + Aadhaar, STP & Exception Review', fn: runPhase58IdentityVerificationTests },
    { name: 'Phase 58.6 KYC UI, DPDP Consent Gate, Tipping-off Safety & PAN Consolidation', fn: runPhase58KycUiAndPanConsolidationTests },
    { name: 'Phase 59 Model A Lender Commitment End-to-End (straight-through + officer review)', fn: runPhase59CommitmentUatTests },
    { name: 'Phase 60 Loan Formation → Agreement → Acceptances → Pre-Disbursement (all-accept + lender-rejects)', fn: runPhase60AgreementUatTests },
    { name: 'Phase 61 Servicing: schedule, simulated EMIs, lender attribution, reversal, DPD + route auth', fn: runPhase61ServicingUatTests },
    { name: 'Phase 62 Registration takeover fix, no fabricated data, prototype retirement', fn: runPhase62Tests },
    { name: 'Phase 63 Security hardening: tracked sessions, exact roles, nonce CSP, dependencies', fn: runPhase63Tests },
    { name: 'Phase 64 Daily delinquency job (IST date, single claimed run, retries)', fn: runPhase64DailyJobTests },
    { name: 'Phase 64 Staging release preflight (secret-free)', fn: runPhase64PreflightTests },
    { name: 'Phase 65 Provider-call layer, Deepvue adapter (simulated), pilot guard', fn: runPhase65ProviderTests },
    { name: 'Phase 65C Disbursement live lock + schedule-at-disbursement', fn: runPhase65DisbursementLockTests },
    { name: 'Phase 65D Lender pay-in, T+1 refund sweep, escrow masking', fn: runPhase65LenderPayinTests },
    { name: 'Phase 65E Disbursement withdraw / reject / cancel', fn: runPhase65DisbursementCancelTests },
    { name: 'Phase 65F Disbursement Desk', fn: runPhase65DisbursementDeskTests },
    { name: 'Phase 65G Escrow ledger postings and controls', fn: runPhase65EscrowLedgerTests },
    { name: 'Phase 65H Escrow reconciliation', fn: runPhase65EscrowReconciliationTests },
    { name: 'Phase 65I Unknown-status transfer safety', fn: runPhase65UnknownTransferSafetyTests },
    { name: 'Phase 65J Borrower repayments and lender payouts', fn: runPhase65BorrowerCollectionsTests },
    { name: 'Phase 65K Borrower Pay-EMI and lender repayments-received APIs', fn: runPhase65RepaymentUiApiTests },
    { name: 'Phase 65L Operations screens (reconciliation, ledger, desk staff labels)', fn: runPhase65OpsScreensTests },
    { name: 'Phase 65M Part-payments and early-payoff quote', fn: runPhase65PartialAndPayoffTests },
    { name: 'Phase 65N Notification preferences', fn: runPhase65NotificationPreferencesTests },
    { name: 'Phase 65P Borrower identity disclosure to committed lenders (Model A)', fn: runPhase65BorrowerDisclosureTests },
    { name: 'Phase 65Q Staff display names', fn: runPhase65StaffDisplayNameTests },
    { name: 'Phase 65R Borrower loan-request declarations', fn: runPhase65BorrowerDeclarationTests },
    { name: 'Phase 65S Digio adapter (unverified, stubbed transport)', fn: runPhase65DigioAdapterTests },
    { name: 'Phase 65T Borrower identity-disclosure consent', fn: runPhase65DisclosureConsentTests },
    { name: 'Phase 65U No fabricated credit scores on listings', fn: runPhase65NoFabricatedScoreTests },
    { name: 'Phase 65V Loan form saves the financial profile', fn: runPhase65FinancialProfileSaveTests },
    { name: 'Phase 65W Server fixes (consent routes, tiebreak, withdrawal, provenance, draft linking)', fn: runPhase65ServerFixesTests },
    { name: 'Phase 65Y Billing-aware provider retries', fn: runPhase65DeepvueBillingRetryTests },
    { name: 'Phase 65Z Deepvue PAN Basic / PAN Plus + pilot routing', fn: runPhase65DeepvuePanAndPilotTests },
    { name: 'Phase 66 Customer-safe error messages', fn: runPhase66UxErrorHelperTests },
    { name: 'Phase 67 Deepvue Device Intelligence', fn: runPhase67DeviceIntelligenceTests },
    { name: 'Phase 68 Deepvue hosted identity workflow', fn: runPhase68IdentityWorkflowTests },
    { name: 'Phase 69 one-tick consent and apply flow', fn: runPhase69ConsentAndApplyTests },
    { name: 'Phase 70 borrower screens', fn: runPhase70BorrowerScreensTests },
    { name: 'Phase 70 end of loan', fn: runPhase70EndOfLoanTests },
    { name: 'Phase 70 journey after funding', fn: runPhase70JourneyTests },
    { name: 'Phase 70 live PAN and bank checks', fn: runPhase70LiveIdentityTests },
    { name: 'Phase 70 review notes and access', fn: runPhase70NotesAccessTests },
    { name: 'Phase 71 email delivery', fn: runPhase71EmailTests },
    { name: 'Phase 71 no invented values', fn: runPhase71NoInventedValuesTests },
    { name: 'Phase 71 rates and labels', fn: runPhase71RatesLabelsTests },
    { name: 'Phase 71 end-to-end journey fixes', fn: runPhase71JourneyFixTests },
    { name: 'Phase 72 DigiLocker Aadhaar and selfie checks', fn: runPhase72IdentityTests },
    { name: 'Phase 72 CI and leftovers', fn: runPhase72LeftoversTests },
    { name: 'Phase 72 scheduled jobs, alerts, sanctions', fn: runPhase72OpsTests },
    { name: 'Phase 73 lifecycle notifications', fn: runPhase73NotificationTests },
    { name: 'Phase 73 borrower KFS, cooling-off, statements', fn: runPhase73BorrowerTests },
    { name: 'Phase 73 lender portfolio and public performance', fn: runPhase73LenderTests },
    { name: 'Phase 73 cooling-off settlement, reminders and overdue alerts', fn: runPhase73SettlementTests },
    { name: 'Phase 74 polish and borrower follow-ups', fn: runPhase74PolishTests },
    { name: 'Phase 74 funding window, EMI day, penal charges', fn: runPhase74FundingTests },
    { name: 'Phase 74 help centre, snapshots, write-off', fn: runPhase74HelpTests },
    { name: 'Phase 75 deadline extension, write-off recovery, pay-in T+1', fn: runPhase75OpsTests },
    { name: 'Phase 75 Hindi language support', fn: runPhase75HindiTests },
    { name: 'Phase 76 statement panel, rupee format, Hindi coverage', fn: runPhase76Tests },
    { name: 'Phase 77 route authorisation matrix', fn: runPhase77RouteAuthTests },
    { name: 'Phase 78 secrets fail closed, vault rekey, env parity, RBAC 500', fn: runPhase78SecurityTests },
    { name: 'Phase 78 borrower fixes (next EMI, IST dates, timeline, KYC states)', fn: runPhase78BorrowerTests },
    { name: 'Phase 78 lender fixes (holdings, exposure, paise, agreements)', fn: runPhase78LenderTests },
    { name: 'Phase 79 staff screens, menus and analytics', fn: runPhase79StaffTests },
    { name: 'Phase 79 modules and retired routes', fn: runPhase79ModuleTests },
    { name: 'Phase 79 KYC document storage, scanning, PDFs', fn: runPhase79DocumentTests },
    { name: 'Phase 26 largest-remainder allocation properties', fn: runLargestRemainderPropertyTestSuite },
    { name: 'Phase 80 Deepvue workflow outcome to KYC decision', fn: runPhase80WorkflowKycTests },
    { name: 'Phase 81 identity policy (face-match threshold)', fn: runPhase81IdentityPolicyTests },
    { name: 'Phase 82 staff screens for API-only features', fn: runPhase82StaffTests },
    { name: 'Phase 82 sandbox outbox, scheduler, CI, readiness', fn: runPhase82OpsTests },
    { name: 'Phase 82 one onboarding journey with the Deepvue workflow', fn: runPhase82OnboardingTests },
    { name: 'Phase 83 public site Hindi, strict sslmode, daily-jobs schedule', fn: runPhase83Tests },
    { name: 'Phase 84 account security, saved searches, diversification', fn: runPhase84Tests },
    { name: 'Phase 85 fixes from the live sandbox journey', fn: runPhase85OperationalFixesTests },
    { name: 'Phase 86 data stored in India and the verified move tool', fn: runPhase86DataResidencyTests },
    { name: 'Phase 87 business-continuity servicing register', fn: runPhase87BcpRegisterTests },
    { name: 'Phase 88 RBI quarterly return', fn: runPhase88QuarterlyReturnTests },
    { name: 'Phase 89 deep-check defect closures (A1-A4, A7-A10)', fn: runPhase89AuditDefectTests },
    { name: 'Phase 89B customer contact and bank changes', fn: runPhase89BContactChangeTests },
    { name: 'Phase 90 income checks, documents and underwriting', fn: runPhase90IncomeCheckTests },
    { name: 'Phase 90 credit quality', fn: runPhase90CreditQualityTests },
    { name: 'Phase 91 complaints, payment help and nominee claims', fn: runPhase91CaseTests },
    { name: 'Phase 92 staff access, two-person approval and customer account blocks', fn: runPhase92StaffAccessTests },
    { name: 'Phase 95 staff lists, export, search, customer pages and overdue follow-ups', fn: runPhase95StaffListsTests },
    { name: 'Phase 94 public pages, error pages and score method', fn: runPhase94PublicPagesTests },
    { name: 'Phase 94 loan terms, compare, calendar and monthly statements', fn: runPhase94CustomerToolsTests },
    { name: 'Phase 94 phone alerts (web push)', fn: runPhase94WebPushTests },
    { name: 'Phase 96 pieces working together, India dates', fn: runPhase96IntegrationTests },
    { name: 'Phase 90 income verification (A5) & staff document viewer (A6)', fn: runPhase90IncomeAndDocViewerTests },
    { name: 'Phase 92 deep-check fixes & grievance reply threads', fn: runPhase92DeepCheckAndThreadsTests },
    { name: 'Phase 93 staff alerts, grievance route hardening & CSV exports', fn: runPhase93AlertsExportsHardeningTests },
    { name: 'Phase 94 customer mutation throttling, CSRF parity & logging hygiene', fn: runPhase94HardeningHygieneTests },
    { name: 'Phase 95 boundaries, strict paise parsing, bounded APIs & COOP header', fn: runPhase95BoundariesPaiseHeadersTests },
    { name: 'Phase 96 MFA recovery codes, FK indexes (074) & force-dynamic parity', fn: runPhase96MfaRecoveryAndDynamicTests },
    { name: 'Phase 98 encrypted grievance file attachments (075)', fn: runPhase98GrievanceAttachmentTests },
    { name: 'Phase 93B ongoing customer checks and compliance registers (083)', fn: runPhase93OngoingChecksTests },
    { name: 'Phase 97 Home Ministry list, mixed-letter names and saved KYC risk (084)', fn: runPhase97ListAndRiskTests },
    { name: 'Phase 98B name spellings, complaint search, hidden match totals, task dates (085)', fn: runPhase98NamesAndTasksTests },
    { name: 'Phase 100 company details, registered texts, daily backups (086)', fn: runPhase100Tests },
    { name: 'Phase 98C independent review of the sanctions and risk changes', fn: runPhase98ReviewTests },
    { name: 'Lender returns helper (XIRR & trailing monthly cash flows)', fn: runReturnsHelperTests },
    { name: 'Sandbox test accounts for every role', fn: runSandboxTestAccountTests },
  ];

  // Optional sharding for constrained runners: TEST_SHARD=k/n runs the k-th contiguous slice of
  // suites (canonical order preserved). Unset (CI, `npm test`) → every suite runs.
  const shard = /^(\d+)\/(\d+)$/.exec(process.env.TEST_SHARD || '');
  const sliceSize = shard ? Math.ceil(suites.length / Number(shard[2])) : suites.length;
  let selected = shard
    ? suites.slice((Number(shard[1]) - 1) * sliceSize, Number(shard[1]) * sliceSize)
    : suites;
  // Developer focus (never set in CI): TEST_FILTER=<substring of suite name> runs matching suites only;
  // TEST_EXTRA=<path relative to tests/>#<exportName> runs a suite that is not yet registered here.
  if (process.env.TEST_FILTER) selected = selected.filter((s) => s.name.includes(String(process.env.TEST_FILTER)));
  if (process.env.TEST_EXTRA) {
    const [modPath, exportName] = String(process.env.TEST_EXTRA).split('#');
    const mod = await import(`./${modPath.replace(/^\.\//, '')}`);
    if (typeof mod[exportName] !== 'function') throw new Error(`TEST_EXTRA: ${exportName} not exported by ${modPath}`);
    selected = [...(process.env.TEST_FILTER ? selected : []), { name: `EXTRA ${exportName}`, fn: mod[exportName] }];
  }
  if (shard) console.log(`TEST_SHARD ${shard[1]}/${shard[2]}: running ${selected.length} of ${suites.length} suites`);

  // Environment isolation: every suite starts from the same process.env and cannot leak changes
  // into the next one (e.g. `process.env.X = undefined` stores the string "undefined").
  const baselineEnv = { ...process.env };
  const restoreEnv = () => {
    for (const key of Object.keys(process.env)) if (!(key in baselineEnv)) delete process.env[key];
    for (const [key, value] of Object.entries(baselineEnv)) if (process.env[key] !== value) process.env[key] = value;
  };

  for (const suite of selected) {
    restoreEnv();
    try {
      // Screening clears nobody against an empty list. Suites that are not about lists start with one made-up entry in each.
      await loadSyntheticSanctionsLists(await PostgresConnectionManager.getClient());
      const res = await suite.fn();
      totalPassed += res.passed;
      totalFailed += res.failed;
      if (res.errors.length > 0) {
        allErrors.push(...res.errors);
      }
    } catch (err: any) {
      totalFailed++;
      allErrors.push(`Suite '${suite.name}' threw unhandled exception: ${err.message}`);
      console.error(`Suite '${suite.name}' failed with error:`, err);
    }
  }

  const durationMs = Date.now() - startTime;

  console.log('\n=============================================================================');
  console.log('TEST SUMMARY RESULTS');
  console.log('=============================================================================');
  console.log(`Total Assertions Passed: ${totalPassed}`);
  console.log(`Total Assertions Failed: ${totalFailed}`);
  console.log(`Execution Duration:      ${durationMs} ms`);

  if (totalFailed > 0) {
    console.error('\nFAILURE DETAILS:');
    allErrors.forEach((e, idx) => console.error(`  ${idx + 1}. ${e}`));
    process.exit(1);
  } else {
    console.log('\nALL PHASE 3, 4, 5 & 6 AUTOMATED TESTS PASSED CLEANLY (100% SUCCESS)!');
    process.exit(0);
  }
}

main().catch(err => {
  console.error('Fatal test runner error:', err);
  process.exit(1);
});
