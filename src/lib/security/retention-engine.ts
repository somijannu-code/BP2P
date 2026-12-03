// =============================================================================
// Statutory Record Retention Engine (Remediated - Phase 7.1)
// Implements: Dual-Clock Record Retention pursuant to PMLA 2002 Section 12(1)
//             and updated RBI KYC Master Directions 2025 Section 58.
// The Dual Clocks:
//   1. Transaction Records Clock: 5 Years from date of individual transaction (Sec 12(1)(a))
//   2. Identity & Relationship Records Clock: 5 Years from LATER of account closure
//      or business relationship termination (Sec 12(1)(c) & (e) & RBI KYC §58)
// Features: Legal Hold freeze, Leap-year safety, and auditable deletion/anonymization workflows.
// =============================================================================

import { PostgresConnectionManager } from '../../db/client';

export type RetentionCategory =
  | 'TRANSACTION_RECORDS'
  | 'CUSTOMER_IDENTIFICATION'
  | 'CUSTOMER_ADDRESS'
  | 'BENEFICIAL_OWNERSHIP'
  | 'KYC_VERIFICATION_EVIDENCE'
  | 'ACCOUNT_FILES'
  | 'BUSINESS_CORRESPONDENCE'
  | 'CONSENT_RECORDS'
  | 'GRIEVANCE_RECORDS';

export type RetentionStatus =
  | 'RETENTION_ACTIVE'
  | 'RETENTION_EXPIRED'
  | 'LEGAL_HOLD'
  | 'DELETION_PENDING_APPROVAL'
  | 'DELETION_APPROVED'
  | 'DELETION_COMPLETED'
  | 'ANONYMIZATION_COMPLETED';

export type ErasureWorkflowStatus =
  | 'ERASURE_ELIGIBLE'
  | 'RETENTION_REQUIRED_BY_LAW'
  | 'LEGAL_HOLD'
  | 'PURPOSE_STILL_ACTIVE'
  | 'PARTIAL_ERASURE_POSSIBLE'
  | 'MANUAL_LEGAL_REVIEW_REQUIRED'
  | 'ERASURE_COMPLETED';

export interface CategoryErasureEvaluation {
  category: 'STATUTORY_FINANCIAL_AND_KYC' | 'TRANSACTION_RECORDS' | 'CONTRACTUAL_SERVICING' | 'OPTIONAL_MARKETING_AND_PREFERENCES';
  status: 'RETENTION_REQUIRED_BY_LAW' | 'ERASURE_ELIGIBLE' | 'PURPOSE_STILL_ACTIVE' | 'LEGAL_HOLD';
  governingStatuteOrBasis: string;
  retentionEndDate?: string;
  isEligibleForErasureNow: boolean;
  explanation: string;
}

export interface ComprehensiveErasureEvaluation {
  overallStatus: ErasureWorkflowStatus;
  isFullyErasable: boolean;
  isPartiallyErasable: boolean;
  categories: CategoryErasureEvaluation[];
  statutoryBasis: string;
  explanation: string;
  rejectionReason?: string;
}

export interface RetentionClockEvaluation {
  category: RetentionCategory;
  triggerType: 'TRANSACTION_DATE' | 'LATER_OF_TERMINATION_OR_CLOSURE' | 'GRIEVANCE_RESOLVED_DATE';
  triggerEvent?: 'ACCOUNT_CLOSURE' | 'RELATIONSHIP_TERMINATION' | 'SIMULTANEOUS' | 'ONGOING_RELATIONSHIP' | 'ACCOUNT_REOPENED';
  triggerDate: string;
  retentionStartDate: string;
  retentionEndDate: string;
  status: RetentionStatus;
  isLegalHold: boolean;
  legalHoldReason?: string;
  isEligibleForErasure: boolean;
  explanation: string;
  statutoryCitation: string;
}

export class StatutoryRetentionEngine {
  /**
   * Statutory retention period for PMLA financial and identity records: 60 Months (5 Years)
   */
  public static readonly PMLA_RETENTION_MONTHS = 60;

  /**
   * Computes statutory retention end date with calendar and leap-year correctness
   * Clamps February 29th additions to February 28th when ending in a non-leap year.
   */
  public static calculateRetentionEndDate(startDate: Date, months: number = 60): Date {
    const end = new Date(startDate.getTime());
    const originalDay = end.getUTCDate();
    const originalMonth = end.getUTCMonth();

    end.setUTCFullYear(end.getUTCFullYear() + Math.floor(months / 12));
    const remMonths = months % 12;
    if (remMonths > 0) {
      end.setUTCMonth(end.getUTCMonth() + remMonths);
    }

    // Leap-year rollover protection (Feb 29 -> Feb 28 on non-leap anniversary)
    if (originalMonth === 1 && originalDay === 29 && end.getUTCMonth() === 2) {
      end.setUTCDate(0); // Clamps back to last day of February
    }

    return end;
  }

  /**
   * Evaluates Clock 1: Transaction Record Retention (PMLA Section 12(1)(a))
   * Trigger: Date of transaction execution
   * Duration: Exactly 5 years from transaction date
   */
  public static evaluateTransactionRecordClock(
    transactionDate: Date,
    asOfDate: Date = new Date(),
    isLegalHold: boolean = false,
    legalHoldReason?: string
  ): RetentionClockEvaluation {
    const retentionEnd = this.calculateRetentionEndDate(transactionDate, this.PMLA_RETENTION_MONTHS);

    let status: RetentionStatus = 'RETENTION_ACTIVE';
    if (isLegalHold) {
      status = 'LEGAL_HOLD';
    } else if (asOfDate >= retentionEnd) {
      status = 'RETENTION_EXPIRED';
    }

    const isEligible = status === 'RETENTION_EXPIRED';

    return {
      category: 'TRANSACTION_RECORDS',
      triggerType: 'TRANSACTION_DATE',
      triggerDate: transactionDate.toISOString(),
      retentionStartDate: transactionDate.toISOString(),
      retentionEndDate: retentionEnd.toISOString(),
      status,
      isLegalHold,
      legalHoldReason: isLegalHold ? legalHoldReason : undefined,
      isEligibleForErasure: isEligible,
      explanation: isLegalHold
        ? `Legal Hold active: ${legalHoldReason}. Records cannot be purged.`
        : isEligible
        ? `Statutory 5-year transaction retention expired on ${retentionEnd.toISOString().slice(0, 10)}. Eligible for archival.`
        : `Statutory retention active until ${retentionEnd.toISOString().slice(0, 10)} (PMLA §12(1)(a)).`,
      statutoryCitation: 'Prevention of Money Laundering Act, 2002 §12(1)(a) & PML Rules 2005 Rule 3',
    };
  }

  /**
   * Evaluates Clock 2: Customer Identity & Relationship Record Retention (PMLA Section 12(1)(c) & (e))
   * Trigger: The LATER of Business Relationship Cessation OR Account Closure
   * Invariant: If customer still has active loans/investments, an open account, or reopened account,
   * the 5-year retention clock has NOT started running.
   */
  public static evaluateCustomerRelationshipClock(params: {
    hasActiveLoansOrInvestments: boolean;
    relationshipTerminatedAt?: Date | null;
    accountClosedAt?: Date | null;
    isAccountReopened?: boolean;
    asOfDate?: Date;
    isLegalHold?: boolean;
    legalHoldReason?: string;
  }): RetentionClockEvaluation {
    const asOfDate = params.asOfDate || new Date();

    // Invariant: Account Reopened resets any prior closure to active relationship
    if (params.isAccountReopened) {
      return {
        category: 'CUSTOMER_IDENTIFICATION',
        triggerType: 'LATER_OF_TERMINATION_OR_CLOSURE',
        triggerEvent: 'ACCOUNT_REOPENED',
        triggerDate: 'ACTIVE_RELATIONSHIP',
        retentionStartDate: asOfDate.toISOString(),
        retentionEndDate: 'INDEFINITE_DURING_ACTIVE_RELATIONSHIP',
        status: params.isLegalHold ? 'LEGAL_HOLD' : 'RETENTION_ACTIVE',
        isLegalHold: Boolean(params.isLegalHold),
        legalHoldReason: params.legalHoldReason,
        isEligibleForErasure: false,
        explanation: 'Account Reopened: Customer account has been reactivated. Retention clock reset to active indefinitely.',
        statutoryCitation: 'PMLA 2002 §12(1)(c) & RBI KYC Directions 2025 §58',
      };
    }

    // Invariant: Active contracts or ongoing relationship prevents clock commencement
    if (
      params.hasActiveLoansOrInvestments ||
      (!params.relationshipTerminatedAt && !params.accountClosedAt)
    ) {
      return {
        category: 'CUSTOMER_IDENTIFICATION',
        triggerType: 'LATER_OF_TERMINATION_OR_CLOSURE',
        triggerEvent: 'ONGOING_RELATIONSHIP',
        triggerDate: 'ACTIVE_RELATIONSHIP',
        retentionStartDate: asOfDate.toISOString(),
        retentionEndDate: 'INDEFINITE_DURING_ACTIVE_RELATIONSHIP',
        status: params.isLegalHold ? 'LEGAL_HOLD' : 'RETENTION_ACTIVE',
        isLegalHold: Boolean(params.isLegalHold),
        legalHoldReason: params.legalHoldReason,
        isEligibleForErasure: false,
        explanation:
          'Active Relationship Invariant: Customer holds active contracts or active account. ' +
          'Under PMLA Section 12(1)(c), the 5-year retention clock only commences upon relationship cessation or account closure.',
        statutoryCitation: 'PMLA 2002 §12(1)(c) & RBI KYC Directions 2025 §58',
      };
    }

    // Determine the precise determining event and date
    let triggerEvent: RetentionClockEvaluation['triggerEvent'] = 'SIMULTANEOUS';
    let triggerDate: Date;

    const termTime = params.relationshipTerminatedAt ? params.relationshipTerminatedAt.getTime() : null;
    const closeTime = params.accountClosedAt ? params.accountClosedAt.getTime() : null;

    if (termTime !== null && closeTime !== null) {
      if (termTime > closeTime) {
        triggerEvent = 'RELATIONSHIP_TERMINATION';
        triggerDate = params.relationshipTerminatedAt!;
      } else if (closeTime > termTime) {
        triggerEvent = 'ACCOUNT_CLOSURE';
        triggerDate = params.accountClosedAt!;
      } else {
        triggerEvent = 'SIMULTANEOUS';
        triggerDate = params.accountClosedAt!;
      }
    } else if (closeTime !== null) {
      // Account closed, relationship termination date not separately recorded
      triggerEvent = 'ACCOUNT_CLOSURE';
      triggerDate = params.accountClosedAt!;
    } else {
      // Relationship terminated, account closure date not separately recorded
      triggerEvent = 'RELATIONSHIP_TERMINATION';
      triggerDate = params.relationshipTerminatedAt!;
    }

    const retentionEnd = this.calculateRetentionEndDate(triggerDate, this.PMLA_RETENTION_MONTHS);

    let status: RetentionStatus = 'RETENTION_ACTIVE';
    if (params.isLegalHold) {
      status = 'LEGAL_HOLD';
    } else if (asOfDate >= retentionEnd) {
      status = 'RETENTION_EXPIRED';
    }

    const isEligible = status === 'RETENTION_EXPIRED';

    return {
      category: 'CUSTOMER_IDENTIFICATION',
      triggerType: 'LATER_OF_TERMINATION_OR_CLOSURE',
      triggerEvent,
      triggerDate: triggerDate.toISOString(),
      retentionStartDate: triggerDate.toISOString(),
      retentionEndDate: retentionEnd.toISOString(),
      status,
      isLegalHold: Boolean(params.isLegalHold),
      legalHoldReason: params.isLegalHold ? params.legalHoldReason : undefined,
      isEligibleForErasure: isEligible,
      explanation: params.isLegalHold
        ? `Legal Hold active: ${params.legalHoldReason}. Records cannot be purged.`
        : isEligible
        ? `Statutory 5-year relationship retention expired on ${retentionEnd.toISOString().slice(0, 10)}. Eligible for erasure/anonymization.`
        : `Statutory retention active until ${retentionEnd.toISOString().slice(0, 10)} (5 years post-${triggerEvent.toLowerCase()} under PMLA §12(1)(c) & RBI KYC §58).`,
      statutoryCitation: 'PMLA 2002 §12(1)(c) & (e) and RBI KYC Master Directions 2025 §58',
    };
  }

  /**
   * Asserts whether a customer DSAR erasure request can legally be fulfilled
   * Fulfills: Direct statutory commands under PMLA Section 12(1) and RBI KYC Section 58
   *           (aligned with future DPDP Act 2023 Section 8(7) purpose-exhaustion erasure mandate
   *           and Section 12(3) Right of Data Principal to Erasure & its statutory compliance exceptions).
   * Note: Section 17(1)(b) applies strictly to courts/tribunals and is NOT used as an NBFC retention ground.
   * Note: Section 12(3) is the specific statutory Right to Erasure, not a general data-minimisation provision.
   */
  public static evaluateDsarDeletionRequest(params: {
    clockEvaluation: RetentionClockEvaluation;
    requestedAt?: Date;
  }): {
    isAllowed: boolean;
    rejectionReason?: string;
    statutoryBasis: string;
  } {
    if (params.clockEvaluation.isLegalHold) {
      return {
        isAllowed: false,
        rejectionReason: `LEGAL_HOLD_ACTIVE: Deletion strictly prohibited due to active regulatory or judicial hold: ${params.clockEvaluation.legalHoldReason}`,
        statutoryBasis: 'PMLA 2002 Section 12 & Judicial Authority',
      };
    }

    if (params.clockEvaluation.status === 'RETENTION_ACTIVE') {
      return {
        isAllowed: false,
        rejectionReason: `STATUTORY_RETENTION_ACTIVE: Data Principal erasure request subordinated to mandatory statutory record retention until ${params.clockEvaluation.retentionEndDate.slice(0, 10)}. Statutory command under PMLA 2002 Section 12(1) and RBI KYC Master Directions 2025 Section 58 (aligned with DPDP Section 8(7) statutory retention carve-out).`,
        statutoryBasis: 'PMLA 2002 Section 12(1)(a)/(c)/(e) & RBI KYC Master Directions 2025 §58',
      };
    }

    return {
      isAllowed: true,
      statutoryBasis: 'PMLA retention expired; erasure permitted under DPDP Section 12(3) statutory right to erasure',
    };
  }

  /**
   * Evaluates comprehensive multi-category customer erasure eligibility.
   * Implements the 7-state erasure workflow taxonomy:
   *   - ERASURE_ELIGIBLE
   *   - RETENTION_REQUIRED_BY_LAW
   *   - LEGAL_HOLD
   *   - PURPOSE_STILL_ACTIVE
   *   - PARTIAL_ERASURE_POSSIBLE
   *   - MANUAL_LEGAL_REVIEW_REQUIRED
   *   - ERASURE_COMPLETED
   *
   * Crucial Principle: Unrelated optional data (e.g. marketing opt-ins and preferences)
   * CAN be erased independently while statutory KYC and financial records remain retained.
   */
  public static evaluateComprehensiveCustomerErasure(params: {
    participantId: number;
    hasActiveLoansOrInvestments: boolean;
    relationshipTerminatedAt?: Date | null;
    accountClosedAt?: Date | null;
    isLegalHold?: boolean;
    legalHoldReason?: string;
    hasMarketingConsentOrPreferences?: boolean;
    asOfDate?: Date;
  }): ComprehensiveErasureEvaluation {
    const asOfDate = params.asOfDate || new Date();

    // 1. Legal Hold unconditionally blocks all erasure across all categories
    if (params.isLegalHold) {
      const holdCategory: CategoryErasureEvaluation = {
        category: 'STATUTORY_FINANCIAL_AND_KYC',
        status: 'LEGAL_HOLD',
        governingStatuteOrBasis: 'Judicial / Regulatory Legal Hold',
        isEligibleForErasureNow: false,
        explanation: `Legal hold active: ${params.legalHoldReason || 'Regulatory freeze'}. All records locked.`,
      };
      return {
        overallStatus: 'LEGAL_HOLD',
        isFullyErasable: false,
        isPartiallyErasable: false,
        categories: [holdCategory],
        statutoryBasis: 'PMLA 2002 Section 12 & Judicial Legal Hold',
        explanation: `Legal hold prevents erasure across all categories: ${params.legalHoldReason}`,
        rejectionReason: `LEGAL_HOLD_ACTIVE: ${params.legalHoldReason}`,
      };
    }

    // 2. Evaluate Statutory Financial & KYC Records (Clock 2)
    const relClock = this.evaluateCustomerCustomerRetentionClock({
      hasActiveLoansOrInvestments: params.hasActiveLoansOrInvestments,
      relationshipTerminatedAt: params.relationshipTerminatedAt,
      accountClosedAt: params.accountClosedAt,
      asOfDate,
    });

    const statutoryCategory: CategoryErasureEvaluation = {
      category: 'STATUTORY_FINANCIAL_AND_KYC',
      status: relClock.isEligibleForErasure
        ? 'ERASURE_ELIGIBLE'
        : params.hasActiveLoansOrInvestments
        ? 'PURPOSE_STILL_ACTIVE'
        : 'RETENTION_REQUIRED_BY_LAW',
      governingStatuteOrBasis: 'PMLA 2002 §12(1)(c)/(e) & RBI KYC Master Directions 2025 §58',
      retentionEndDate: relClock.retentionEndDate,
      isEligibleForErasureNow: relClock.isEligibleForErasure,
      explanation: relClock.explanation,
    };

    // 3. Evaluate Optional Marketing & Preferences Data
    // Principle: Marketing data is NOT subject to PMLA retention! It is erasable independently.
    const marketingCategory: CategoryErasureEvaluation = {
      category: 'OPTIONAL_MARKETING_AND_PREFERENCES',
      status: 'ERASURE_ELIGIBLE',
      governingStatuteOrBasis: 'DPDP Act 2023 §6(4) & §8(7) (Consent withdrawal & purpose-exhaustion erasure)',
      isEligibleForErasureNow: true,
      explanation: 'Marketing opt-ins and promotional preferences are not subject to statutory PMLA retention and can be erased immediately upon request.',
    };

    const categories: CategoryErasureEvaluation[] = [statutoryCategory, marketingCategory];

    // Determine Overall Status
    if (statutoryCategory.isEligibleForErasureNow) {
      // Both statutory and marketing data are eligible for complete erasure
      return {
        overallStatus: 'ERASURE_ELIGIBLE',
        isFullyErasable: true,
        isPartiallyErasable: false,
        categories,
        statutoryBasis: 'PMLA statutory retention period lapsed; complete erasure authorized under DPDP Section 12(3)',
        explanation: 'All statutory financial and relationship retention periods have expired. Complete customer erasure is legally authorized.',
      };
    }

    // Statutory records are retained, but optional marketing data can be selectively erased
    if (params.hasMarketingConsentOrPreferences) {
      return {
        overallStatus: 'PARTIAL_ERASURE_POSSIBLE',
        isFullyErasable: false,
        isPartiallyErasable: true,
        categories,
        statutoryBasis: 'PMLA §12(1) mandates retention of financial/KYC records; DPDP §8(7)/§12(3) permits selective erasure of optional marketing data',
        explanation: 'Statutory records (KYC, transactions, contracts) must be retained until statutory retention lapses, but optional marketing and promotional preference data can be erased immediately.',
        rejectionReason: `STATUTORY_RETENTION_ACTIVE: Financial/KYC records retained until ${statutoryCategory.retentionEndDate?.slice(0, 10)}. Optional marketing records are eligible for selective erasure.`,
      };
    }

    // No optional data present, and statutory records must be retained
    const overallStatus: ErasureWorkflowStatus = params.hasActiveLoansOrInvestments
      ? 'PURPOSE_STILL_ACTIVE'
      : 'RETENTION_REQUIRED_BY_LAW';

    return {
      overallStatus,
      isFullyErasable: false,
      isPartiallyErasable: false,
      categories: [statutoryCategory],
      statutoryBasis: 'PMLA 2002 Section 12(1) & RBI KYC Master Directions 2025 §58',
      explanation: statutoryCategory.explanation,
      rejectionReason: `STATUTORY_RETENTION_ACTIVE: Data Principal erasure request subordinated to mandatory statutory record retention until ${statutoryCategory.retentionEndDate?.slice(0, 10)}.`,
    };
  }

  /**
   * Helper alias for evaluating customer relationship retention clock
   */
  public static evaluateCustomerCustomerRetentionClock(params: {
    hasActiveLoansOrInvestments: boolean;
    relationshipTerminatedAt?: Date | null;
    accountClosedAt?: Date | null;
    isAccountReopened?: boolean;
    asOfDate?: Date;
    isLegalHold?: boolean;
    legalHoldReason?: string;
  }): RetentionClockEvaluation {
    return this.evaluateCustomerRelationshipClock(params);
  }

  /**
   * Executes selective erasure of optional marketing data while strictly preserving statutory records.
   */
  public static async executeSelectiveErasure(params: {
    participantId: number;
    executedByUserId?: number;
    dbClient?: any;
  }): Promise<{
    status: ErasureWorkflowStatus;
    erasedCategories: string[];
    retainedCategories: string[];
  }> {
    const db = params.dbClient || (await PostgresConnectionManager.getClient());

    // Erase optional marketing consent records
    await db.query(
      `DELETE FROM customer_consent_records
       WHERE participant_id = $1 AND purpose_code = 'MARKETING_OPT_IN';`,
      [params.participantId]
    );

    const erasedCategories = ['OPTIONAL_MARKETING_AND_PREFERENCES'];
    const retainedCategories = ['STATUTORY_FINANCIAL_AND_KYC', 'TRANSACTION_RECORDS'];

    // Audit the selective erasure execution
    await db.query(
      `INSERT INTO selective_erasure_audit_log
       (participant_id, erasure_workflow_status, erased_categories, retained_categories, statutory_retention_reasons, executed_by_user_id)
       VALUES ($1, 'PARTIAL_ERASURE_POSSIBLE', $2, $3, $4, $5);`,
      [
        params.participantId,
        JSON.stringify(erasedCategories),
        JSON.stringify(retainedCategories),
        JSON.stringify({
          retainedReason: 'PMLA 2002 §12(1) & RBI KYC Directions 2025 §58 statutory retention active',
        }),
        params.executedByUserId || null,
      ]
    );

    return {
      status: 'PARTIAL_ERASURE_POSSIBLE',
      erasedCategories,
      retainedCategories,
    };
  }

  /**
   * Applies an official Legal Hold to an entity or participant
   */
  public static async placeLegalHold(
    entryId: string,
    reason: string,
    placedByUserId: number,
    dbClient?: any
  ): Promise<void> {
    const db = dbClient || (await PostgresConnectionManager.getClient());

    await db.query(
      `UPDATE record_retention_entries
       SET is_legal_hold = TRUE,
           retention_status = 'LEGAL_HOLD',
           legal_hold_reason = $1,
           legal_hold_placed_at = CURRENT_TIMESTAMP,
           legal_hold_placed_by = $2
       WHERE id = $3;`,
      [reason, placedByUserId, entryId]
    );
  }

  /**
   * Releases an official Legal Hold, returning the entry to its chronological state
   */
  public static async releaseLegalHold(
    entryId: string,
    releaseNote: string,
    releasedByUserId: number,
    dbClient?: any
  ): Promise<void> {
    const db = dbClient || (await PostgresConnectionManager.getClient());

    const entryRes = await db.query('SELECT retention_end_date FROM record_retention_entries WHERE id = $1', [entryId]);
    if (entryRes.rows.length === 0) {
      throw new Error(`Retention entry ${entryId} not found.`);
    }

    const endDate = new Date(entryRes.rows[0].retention_end_date);
    const newStatus: RetentionStatus = new Date() >= endDate ? 'RETENTION_EXPIRED' : 'RETENTION_ACTIVE';

    await db.query(
      `UPDATE record_retention_entries
       SET is_legal_hold = FALSE,
           retention_status = $1,
           audit_metadata = audit_metadata || jsonb_build_object('legal_hold_released_at', CURRENT_TIMESTAMP, 'released_by', $2::bigint, 'note', $3::text)
       WHERE id = $4;`,
      [newStatus, releasedByUserId, releaseNote, entryId]
    );
  }
}
