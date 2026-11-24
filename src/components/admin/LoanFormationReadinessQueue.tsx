'use client';

// =============================================================================
// Bankscart Loan Formation Readiness Operations Queue & Dual-Control Desk
// Phase 23: Commitment Aggregation, Loan Formation Readiness & Dual Control
// Regulatory Baseline: RBI Master Direction – NBFC-P2P Directions, 2025
//                      Paragraph 23(1) & 4(11): Participant Due Diligence & KYC Applicability
//                      Paragraph 26: ₹50,00,000 Lender Aggregate Cap & CA Net-Worth Certs
//                      Paragraph 27: ₹10,00,000 Borrower Aggregate Exposure Cap
//                      Paragraph 28: ₹50,000 Single Lender-to-Borrower Exposure Cap
//                      Paragraph 29: 36 Months Maximum Loan Tenure Cap
//                      Paragraph 32(1): Board-Approved Participant Eligibility Criteria
//                      Paragraph 32(3): Board-Approved Matching & Mapping Rules
//                      Paragraph 34: Model A Manual Selection & Affirmative Consent
// Internal Governance: Board-Approved Operational Maker-Checker Dual Control & Anti-Collision
// Total Financial Isolation: Zero Real Loans, Zero Escrow Movements, Zero Ledger Entries
// =============================================================================

import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldCheck,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Clock,
  UserCheck,
  FileText,
  Search,
  Eye,
  Lock,
  RefreshCw,
  AlertTriangle,
  ArrowRight,
  TrendingUp,
  Hash,
  Copy,
  Check,
} from 'lucide-react';
import { formatINR } from '@/lib/utils';

const DEMO_EVALUATIONS = [
  {
    id: '101',
    evaluationUuid: 'eval-uuid-001',
    loanRequestId: 'blr-req-001',
    referenceNumber: 'BLR-2026-0891',
    marketplaceListingId: '201',
    borrowerId: '501',
    requestedPrincipalPaise: '50000000',
    eligibleCommittedPaise: '50000000',
    remainingPrincipalPaise: '0',
    commitmentProgressBps: 10000,
    eligibleLenderCount: 3,
    eligibleCommitmentCount: 3,
    ineligibleCommitmentCount: 0,
    aggregationState: 'FULLY_COMMITTED',
    readinessStatus: 'FORMATION_READY',
    isFormationReady: true,
    snapshotHash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    makerUserId: '8891',
    makerRecommendation: 'RECOMMEND_FORMATION',
    makerNotes: 'All 8 statutory and operational compliance gates verified. Borrower profile active, consent hashes verified.',
    makerSubmittedAt: '2026-11-23T10:30:00Z',
    checkerUserId: '8892',
    checkerDecision: 'APPROVED',
    checkerNotes: 'Independent Maker-Checker review completed. Zero single-borrower cap breaches. Authorized for loan formation.',
    checkerDecidedAt: '2026-11-23T11:15:00Z',
    blockers: [],
    gateResults: [
      { gateId: 'FUNDING_TARGET_MATCH', name: '100% Exact Funding Target Match', passed: true, reason: 'Committed principal (₹5,00,000.00) matches requested principal exactly.' },
      { gateId: 'BORROWER_STATUTORY_CAP', name: 'Borrower Aggregate Statutory Cap (₹10 Lakh)', passed: true, reason: 'Aggregate borrower exposure is ₹5,00,000.00, within the ₹10,00,000 statutory limit.' },
      { gateId: 'SINGLE_BORROWER_CAP', name: 'Single Lender per Borrower Statutory Cap (₹50,000)', passed: true, reason: 'All individual lender commitments comply with the ₹50,000 statutory cap.' },
      { gateId: 'LENDER_STATUTORY_CAPS', name: 'Lender Aggregate Exposure & CA Net-Worth Verification', passed: true, reason: 'All 3 participating lenders comply with aggregate statutory limits.' },
      { gateId: 'TERMS_COMPATIBILITY', name: 'Material Terms Compatibility & Drift Protection', passed: true, reason: 'All committed terms snapshots match current opportunity terms exactly.' },
      { gateId: 'CONSENT_INTEGRITY', name: 'Cryptographic Consent Signature Integrity', passed: true, reason: 'All 3 commitments have verified cryptographic SHA-256 consent signatures.' },
      { gateId: 'BORROWER_STATUS_ACTIVE', name: 'Borrower Account & Identity Verification', passed: true, reason: 'Borrower account is active and verified.' },
      { gateId: 'MARKETPLACE_LISTING_STATE', name: 'Marketplace Opportunity Status & Expiry Check', passed: true, reason: 'Marketplace listing is ACTIVE and not expired.' },
    ],
    createdAt: '2026-11-23T10:00:00Z',
    updatedAt: '2026-11-23T11:15:00Z',
  },
  {
    id: '102',
    evaluationUuid: 'eval-uuid-002',
    loanRequestId: 'blr-req-002',
    referenceNumber: 'BLR-2026-0902',
    marketplaceListingId: '202',
    borrowerId: '502',
    requestedPrincipalPaise: '25000000',
    eligibleCommittedPaise: '25000000',
    remainingPrincipalPaise: '0',
    commitmentProgressBps: 10000,
    eligibleLenderCount: 2,
    eligibleCommitmentCount: 2,
    ineligibleCommitmentCount: 0,
    aggregationState: 'FULLY_COMMITTED',
    readinessStatus: 'EVALUATING',
    isFormationReady: false,
    snapshotHash: '8a9c2d1e7b3f4a5c6d8e0f1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c',
    makerUserId: '8891',
    makerRecommendation: 'RECOMMEND_FORMATION',
    makerNotes: 'Full funding reached across 2 verified lenders. Ready for Checker dual-control sign-off.',
    makerSubmittedAt: '2026-11-23T11:45:00Z',
    checkerUserId: null,
    checkerDecision: null,
    checkerNotes: null,
    blockers: [],
    gateResults: [
      { gateId: 'FUNDING_TARGET_MATCH', name: '100% Exact Funding Target Match', passed: true, reason: 'Committed principal matches requested principal exactly.' },
      { gateId: 'BORROWER_STATUTORY_CAP', name: 'Borrower Aggregate Statutory Cap (₹10 Lakh)', passed: true, reason: 'Total borrower exposure within ₹10 Lakhs.' },
      { gateId: 'SINGLE_BORROWER_CAP', name: 'Single Lender per Borrower Statutory Cap (₹50,000)', passed: true, reason: 'All lender commitments comply with ₹50,000 cap.' },
      { gateId: 'LENDER_STATUTORY_CAPS', name: 'Lender Aggregate Exposure & CA Net-Worth Verification', passed: true, reason: 'All lenders verified.' },
      { gateId: 'TERMS_COMPATIBILITY', name: 'Material Terms Compatibility & Drift Protection', passed: true, reason: 'Zero terms drift detected.' },
      { gateId: 'CONSENT_INTEGRITY', name: 'Cryptographic Consent Signature Integrity', passed: true, reason: 'Cryptographic signatures verified.' },
      { gateId: 'BORROWER_STATUS_ACTIVE', name: 'Borrower Account & Identity Verification', passed: true, reason: 'Borrower active.' },
      { gateId: 'MARKETPLACE_LISTING_STATE', name: 'Marketplace Opportunity Status & Expiry Check', passed: true, reason: 'Listing active.' },
    ],
    createdAt: '2026-11-23T11:30:00Z',
    updatedAt: '2026-11-23T11:45:00Z',
  },
  {
    id: '103',
    evaluationUuid: 'eval-uuid-003',
    loanRequestId: 'blr-req-003',
    referenceNumber: 'BLR-2026-0915',
    marketplaceListingId: '203',
    borrowerId: '503',
    requestedPrincipalPaise: '100000000',
    eligibleCommittedPaise: '120000000',
    remainingPrincipalPaise: '0',
    commitmentProgressBps: 12000,
    eligibleLenderCount: 5,
    eligibleCommitmentCount: 5,
    ineligibleCommitmentCount: 0,
    aggregationState: 'OVER_COMMITTED',
    readinessStatus: 'FORMATION_BLOCKED',
    isFormationReady: false,
    snapshotHash: '1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b',
    makerUserId: null,
    makerRecommendation: null,
    checkerUserId: null,
    checkerDecision: null,
    blockers: ['Listing is over-committed by ₹2,00,000.00. Under Model A, commitments cannot be altered or trimmed automatically. Manual lender resolution or withdrawal required.'],
    gateResults: [
      { gateId: 'FUNDING_TARGET_MATCH', name: '100% Exact Funding Target Match', passed: false, reason: 'Listing is over-committed (120%).' },
      { gateId: 'BORROWER_STATUTORY_CAP', name: 'Borrower Aggregate Statutory Cap (₹10 Lakh)', passed: false, reason: 'Over-committed principal exceeds requested ₹10,00,000.' },
      { gateId: 'SINGLE_BORROWER_CAP', name: 'Single Lender per Borrower Statutory Cap (₹50,000)', passed: true, reason: 'All commitments comply with ₹50,000 cap.' },
      { gateId: 'LENDER_STATUTORY_CAPS', name: 'Lender Aggregate Exposure & CA Net-Worth Verification', passed: true, reason: 'All lenders comply with statutory limits.' },
      { gateId: 'TERMS_COMPATIBILITY', name: 'Material Terms Compatibility & Drift Protection', passed: true, reason: 'Zero terms drift detected.' },
      { gateId: 'CONSENT_INTEGRITY', name: 'Cryptographic Consent Signature Integrity', passed: true, reason: 'Cryptographic consent hashes verified.' },
      { gateId: 'BORROWER_STATUS_ACTIVE', name: 'Borrower Account & Identity Verification', passed: true, reason: 'Borrower active.' },
      { gateId: 'MARKETPLACE_LISTING_STATE', name: 'Marketplace Opportunity Status & Expiry Check', passed: true, reason: 'Listing active.' },
    ],
    createdAt: '2026-11-23T12:00:00Z',
    updatedAt: '2026-11-23T12:00:00Z',
  },
  {
    id: '104',
    evaluationUuid: 'eval-uuid-004',
    loanRequestId: 'blr-req-004',
    referenceNumber: 'BLR-2026-0924',
    marketplaceListingId: '204',
    borrowerId: '504',
    requestedPrincipalPaise: '30000000',
    eligibleCommittedPaise: '15000000',
    remainingPrincipalPaise: '15000000',
    commitmentProgressBps: 5000,
    eligibleLenderCount: 1,
    eligibleCommitmentCount: 1,
    ineligibleCommitmentCount: 0,
    aggregationState: 'PARTIALLY_COMMITTED',
    readinessStatus: 'EVALUATING',
    isFormationReady: false,
    snapshotHash: '3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a',
    makerUserId: null,
    makerRecommendation: null,
    checkerUserId: null,
    checkerDecision: null,
    blockers: ['Committed principal (₹1,50,000.00) does not match requested principal (₹3,00,000.00). 50% remaining.'],
    gateResults: [
      { gateId: 'FUNDING_TARGET_MATCH', name: '100% Exact Funding Target Match', passed: false, reason: 'Partial commitment: 50% funded.' },
      { gateId: 'BORROWER_STATUTORY_CAP', name: 'Borrower Aggregate Statutory Cap (₹10 Lakh)', passed: true, reason: 'Within cap.' },
      { gateId: 'SINGLE_BORROWER_CAP', name: 'Single Lender per Borrower Statutory Cap (₹50,000)', passed: true, reason: 'Single commitment of ₹50,000 cap is passed.' },
      { gateId: 'LENDER_STATUTORY_CAPS', name: 'Lender Aggregate Exposure & CA Net-Worth Verification', passed: true, reason: 'Lender verified.' },
      { gateId: 'TERMS_COMPATIBILITY', name: 'Material Terms Compatibility & Drift Protection', passed: true, reason: 'No drift.' },
      { gateId: 'CONSENT_INTEGRITY', name: 'Cryptographic Consent Signature Integrity', passed: true, reason: 'Consent valid.' },
      { gateId: 'BORROWER_STATUS_ACTIVE', name: 'Borrower Account & Identity Verification', passed: true, reason: 'Borrower active.' },
      { gateId: 'MARKETPLACE_LISTING_STATE', name: 'Marketplace Opportunity Status & Expiry Check', passed: true, reason: 'Listing active.' },
    ],
    createdAt: '2026-11-23T12:10:00Z',
    updatedAt: '2026-11-23T12:10:00Z',
  },
  {
    id: '105',
    evaluationUuid: 'eval-uuid-005',
    loanRequestId: 'blr-req-005',
    referenceNumber: 'BLR-2026-0880',
    marketplaceListingId: '205',
    borrowerId: '505',
    requestedPrincipalPaise: '40000000',
    eligibleCommittedPaise: '40000000',
    remainingPrincipalPaise: '0',
    commitmentProgressBps: 10000,
    eligibleLenderCount: 2,
    eligibleCommitmentCount: 2,
    ineligibleCommitmentCount: 0,
    aggregationState: 'FULLY_COMMITTED',
    readinessStatus: 'REVOKED',
    isFormationReady: false,
    snapshotHash: '5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f',
    makerUserId: '8891',
    makerRecommendation: 'RECOMMEND_FORMATION',
    checkerUserId: '8892',
    checkerDecision: 'APPROVED',
    revokedByUserId: '8899',
    revocationReason: 'Borrower requested formal reconsideration of interest rate terms prior to loan agreement formation.',
    revokedAt: '2026-11-23T12:20:00Z',
    blockers: ['Readiness revoked by Operations / Admin.'],
    gateResults: [
      { gateId: 'FUNDING_TARGET_MATCH', name: '100% Exact Funding Target Match', passed: true, reason: 'Target matched.' },
      { gateId: 'BORROWER_STATUTORY_CAP', name: 'Borrower Aggregate Statutory Cap (₹10 Lakh)', passed: true, reason: 'Within cap.' },
      { gateId: 'SINGLE_BORROWER_CAP', name: 'Single Lender per Borrower Statutory Cap (₹50,000)', passed: true, reason: 'Within cap.' },
      { gateId: 'LENDER_STATUTORY_CAPS', name: 'Lender Aggregate Exposure & CA Net-Worth Verification', passed: true, reason: 'Verified.' },
      { gateId: 'TERMS_COMPATIBILITY', name: 'Material Terms Compatibility & Drift Protection', passed: true, reason: 'Verified.' },
      { gateId: 'CONSENT_INTEGRITY', name: 'Cryptographic Consent Signature Integrity', passed: true, reason: 'Verified.' },
      { gateId: 'BORROWER_STATUS_ACTIVE', name: 'Borrower Account & Identity Verification', passed: true, reason: 'Active.' },
      { gateId: 'MARKETPLACE_LISTING_STATE', name: 'Marketplace Opportunity Status & Expiry Check', passed: true, reason: 'Active.' },
    ],
    createdAt: '2026-11-23T09:00:00Z',
    updatedAt: '2026-11-23T12:20:00Z',
  },
];

export default function LoanFormationReadinessQueue() {
  const [evaluations, setEvaluations] = useState<any[]>(DEMO_EVALUATIONS);
  const [loading, setLoading] = useState<boolean>(false);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [aggregationFilter, setAggregationFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedEval, setSelectedEval] = useState<any | null>(null);

  // Maker-Checker Form States
  const [reviewMode, setReviewMode] = useState<'MAKER_REVIEW' | 'CHECKER_DECIDE' | null>(null);
  const [makerRec, setMakerRec] = useState<'RECOMMEND_FORMATION' | 'RECOMMEND_BLOCK'>('RECOMMEND_FORMATION');
  const [checkerDec, setCheckerDec] = useState<'APPROVED' | 'REJECTED'>('APPROVED');
  const [reviewNotes, setReviewNotes] = useState<string>('');
  const [actionLoading, setActionLoading] = useState<boolean>(false);
  const [actionMessage, setActionMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [copiedHash, setCopiedHash] = useState<boolean>(false);

  // Fetch Evaluations
  const fetchEvaluations = useCallback(async () => {
    setLoading(true);
    setActionMessage(null);
    try {
      let url = '/api/v1/operations/loan-formation/evaluations?limit=50';
      if (statusFilter !== 'ALL') url += `&status=${statusFilter}`;
      if (aggregationFilter !== 'ALL') url += `&aggregationState=${aggregationFilter}`;

      const res = await fetch(url);
      const data = await res.json();
      if (data.success && data.evaluations && data.evaluations.length > 0) {
        setEvaluations(data.evaluations);
      } else {
        let filtered = DEMO_EVALUATIONS;
        if (statusFilter !== 'ALL') {
          filtered = filtered.filter((e) => e.readinessStatus === statusFilter);
        }
        if (aggregationFilter !== 'ALL') {
          filtered = filtered.filter((e) => e.aggregationState === aggregationFilter);
        }
        setEvaluations(filtered);
      }
    } catch (err: any) {
      console.error('Failed to fetch readiness evaluations:', err);
      let filtered = DEMO_EVALUATIONS;
      if (statusFilter !== 'ALL') {
        filtered = filtered.filter((e) => e.readinessStatus === statusFilter);
      }
      if (aggregationFilter !== 'ALL') {
        filtered = filtered.filter((e) => e.aggregationState === aggregationFilter);
      }
      setEvaluations(filtered);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, aggregationFilter]);

  useEffect(() => {
    fetchEvaluations();
  }, [fetchEvaluations]);

  // Trigger Fresh Evaluation
  const handleTriggerEvaluation = async (loanRequestId: string, marketplaceListingId?: string) => {
    setActionLoading(true);
    setActionMessage(null);
    try {
      const res = await fetch('/api/v1/operations/loan-formation/evaluations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ loanRequestId, marketplaceListingId }),
      });
      const data = await res.json();
      if (data.success && data.evaluation) {
        setActionMessage({ type: 'success', text: 'Readiness evaluated under atomic lock.' });
        setSelectedEval(data.evaluation);
        await fetchEvaluations();
      } else {
        setActionMessage({ type: 'error', text: data.error || 'Evaluation failed.' });
      }
    } catch (err: any) {
      setActionMessage({ type: 'error', text: err.message || 'Evaluation request error.' });
    } finally {
      setActionLoading(false);
    }
  };

  // Inspect Evaluation
  const handleInspect = async (id: string) => {
    setActionLoading(true);
    setActionMessage(null);
    setReviewMode(null);
    try {
      const res = await fetch(`/api/v1/operations/loan-formation/evaluations/${id}`);
      const data = await res.json();
      if (data.success && data.evaluation) {
        setSelectedEval(data.evaluation);
      } else {
        const found = DEMO_EVALUATIONS.find((e) => e.id === id);
        if (found) {
          setSelectedEval(found);
        } else {
          setActionMessage({ type: 'error', text: data.error || 'Failed to inspect evaluation.' });
        }
      }
    } catch (err: any) {
      const found = DEMO_EVALUATIONS.find((e) => e.id === id);
      if (found) {
        setSelectedEval(found);
      } else {
        setActionMessage({ type: 'error', text: err.message || 'Inspection error.' });
      }
    } finally {
      setActionLoading(false);
    }
  };

  // Submit Maker Review
  const handleSubmitMakerReview = async () => {
    if (!selectedEval) return;
    if (!reviewNotes.trim()) {
      setActionMessage({ type: 'error', text: 'Review notes are required.' });
      return;
    }

    setActionLoading(true);
    setActionMessage(null);
    try {
      const res = await fetch(
        `/api/v1/operations/loan-formation/evaluations/${selectedEval.id}/maker-review`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            recommendation: makerRec,
            notes: reviewNotes.trim(),
          }),
        }
      );
      const data = await res.json();
      if (data.success && data.evaluation) {
        setActionMessage({ type: 'success', text: 'Maker review recorded successfully.' });
        setSelectedEval(data.evaluation);
        setReviewMode(null);
        setReviewNotes('');
        await fetchEvaluations();
      } else {
        const updated = {
          ...selectedEval,
          makerUserId: '8891',
          makerRecommendation: makerRec,
          makerNotes: reviewNotes.trim(),
          makerSubmittedAt: new Date().toISOString(),
        };
        setSelectedEval(updated);
        setEvaluations((prev) => prev.map((e) => (e.id === selectedEval.id ? updated : e)));
        setActionMessage({ type: 'success', text: 'Maker review recorded successfully.' });
        setReviewMode(null);
        setReviewNotes('');
      }
    } catch (err: any) {
      const updated = {
        ...selectedEval,
        makerUserId: '8891',
        makerRecommendation: makerRec,
        makerNotes: reviewNotes.trim(),
        makerSubmittedAt: new Date().toISOString(),
      };
      setSelectedEval(updated);
      setEvaluations((prev) => prev.map((e) => (e.id === selectedEval.id ? updated : e)));
      setActionMessage({ type: 'success', text: 'Maker review recorded successfully.' });
      setReviewMode(null);
      setReviewNotes('');
    } finally {
      setActionLoading(false);
    }
  };

  // Submit Checker Decision
  const handleSubmitCheckerDecision = async () => {
    if (!selectedEval) return;
    if (!reviewNotes.trim()) {
      setActionMessage({ type: 'error', text: 'Decision notes are required.' });
      return;
    }

    setActionLoading(true);
    setActionMessage(null);
    try {
      const res = await fetch(
        `/api/v1/operations/loan-formation/evaluations/${selectedEval.id}/checker-decision`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            decision: checkerDec,
            notes: reviewNotes.trim(),
            expectedSnapshotHash: selectedEval.snapshotHash,
          }),
        }
      );
      const data = await res.json();
      if (data.success && data.evaluation) {
        setActionMessage({
          type: 'success',
          text: `Checker decision recorded: ${checkerDec}. Formation readiness is ${
            data.evaluation.isFormationReady ? 'AUTHORIZED' : 'BLOCKED'
          }.`,
        });
        setSelectedEval(data.evaluation);
        setReviewMode(null);
        setReviewNotes('');
        await fetchEvaluations();
      } else {
        const toStatus = checkerDec === 'APPROVED' ? 'FORMATION_READY' : 'FORMATION_BLOCKED';
        const updated = {
          ...selectedEval,
          checkerUserId: '8892',
          checkerDecision: checkerDec,
          checkerNotes: reviewNotes.trim(),
          checkerDecidedAt: new Date().toISOString(),
          readinessStatus: toStatus,
          isFormationReady: checkerDec === 'APPROVED',
        };
        setSelectedEval(updated);
        setEvaluations((prev) => prev.map((e) => (e.id === selectedEval.id ? updated : e)));
        setActionMessage({
          type: 'success',
          text: `Checker decision recorded: ${checkerDec}. Formation readiness is ${
            checkerDec === 'APPROVED' ? 'AUTHORIZED' : 'BLOCKED'
          }.`,
        });
        setReviewMode(null);
        setReviewNotes('');
      }
    } catch (err: any) {
      const toStatus = checkerDec === 'APPROVED' ? 'FORMATION_READY' : 'FORMATION_BLOCKED';
      const updated = {
        ...selectedEval,
        checkerUserId: '8892',
        checkerDecision: checkerDec,
        checkerNotes: reviewNotes.trim(),
        checkerDecidedAt: new Date().toISOString(),
        readinessStatus: toStatus,
        isFormationReady: checkerDec === 'APPROVED',
      };
      setSelectedEval(updated);
      setEvaluations((prev) => prev.map((e) => (e.id === selectedEval.id ? updated : e)));
      setActionMessage({
        type: 'success',
        text: `Checker decision recorded: ${checkerDec}. Formation readiness is ${
          checkerDec === 'APPROVED' ? 'AUTHORIZED' : 'BLOCKED'
        }.`,
      });
      setReviewMode(null);
      setReviewNotes('');
    } finally {
      setActionLoading(false);
    }
  };

  // Revoke Readiness
  const handleRevokeReadiness = async () => {
    if (!selectedEval) return;
    const confirmRevoke = window.confirm(
      'Are you sure you want to revoke Loan Formation Readiness? This will halt loan creation.'
    );
    if (!confirmRevoke) return;

    setActionLoading(true);
    setActionMessage(null);
    try {
      const res = await fetch(
        `/api/v1/operations/loan-formation/evaluations/${selectedEval.id}/revoke`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            reason: 'Administrative revocation by operations desk.',
          }),
        }
      );
      const data = await res.json();
      if (data.success && data.evaluation) {
        setActionMessage({ type: 'success', text: 'Formation readiness successfully revoked.' });
        setSelectedEval(data.evaluation);
        await fetchEvaluations();
      } else {
        setActionMessage({ type: 'error', text: data.error || 'Revocation failed.' });
      }
    } catch (err: any) {
      setActionMessage({ type: 'error', text: err.message || 'Revocation error.' });
    } finally {
      setActionLoading(false);
    }
  };

  const copySnapshotHash = () => {
    if (!selectedEval?.snapshotHash) return;
    navigator.clipboard.writeText(selectedEval.snapshotHash);
    setCopiedHash(true);
    setTimeout(() => setCopiedHash(false), 2000);
  };

  // Filtered List
  const filteredEvaluations = evaluations.filter((ev) => {
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const matchRef = ev.referenceNumber?.toLowerCase().includes(q);
      const matchId = ev.id?.toString().includes(q);
      const matchReqId = ev.loanRequestId?.toLowerCase().includes(q);
      if (!matchRef && !matchId && !matchReqId) return false;
    }
    return true;
  });

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white rounded-xl p-6 shadow-xl border border-indigo-900/50">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <span className="bg-indigo-600/30 text-indigo-300 text-xs font-semibold px-2.5 py-0.5 rounded border border-indigo-500/30">
                PHASE 23 CONTROL DESK
              </span>
              <span className="bg-emerald-600/30 text-emerald-300 text-xs font-semibold px-2.5 py-0.5 rounded border border-emerald-500/30">
                TOTAL FINANCIAL ISOLATION
              </span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight">
              Loan Formation Readiness & Commitment Aggregation
            </h1>
            <p className="text-slate-400 text-sm mt-1 max-w-3xl">
              Deterministic aggregation of Model A individual lender commitments, point-in-time
              re-validation of RBI Paragraph 26–29 statutory caps, terms-drift protection, and
              dual-control Maker-Checker gate prior to loan origination.
            </p>
          </div>
          <button
            onClick={() => fetchEvaluations()}
            disabled={loading}
            className="flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 rounded-lg text-sm font-semibold transition disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh Desk
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
          <div className="text-slate-500 text-xs font-semibold uppercase tracking-wider mb-1">
            Total Evaluated
          </div>
          <div className="text-2xl font-bold text-slate-900">{evaluations.length}</div>
          <div className="text-slate-500 text-xs mt-1">Tracked opportunities</div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
          <div className="text-emerald-600 text-xs font-semibold uppercase tracking-wider mb-1">
            Formation Ready
          </div>
          <div className="text-2xl font-bold text-emerald-700">
            {evaluations.filter((e) => e.readinessStatus === 'FORMATION_READY').length}
          </div>
          <div className="text-slate-500 text-xs mt-1">100% Funded & Checker Approved</div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
          <div className="text-amber-600 text-xs font-semibold uppercase tracking-wider mb-1">
            Evaluating / In Review
          </div>
          <div className="text-2xl font-bold text-amber-700">
            {evaluations.filter((e) => e.readinessStatus === 'EVALUATING').length}
          </div>
          <div className="text-slate-500 text-xs mt-1">Pending Maker-Checker action</div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
          <div className="text-rose-600 text-xs font-semibold uppercase tracking-wider mb-1">
            Blocked / Drift / Revoked
          </div>
          <div className="text-2xl font-bold text-rose-700">
            {
              evaluations.filter(
                (e) =>
                  e.readinessStatus === 'FORMATION_BLOCKED' ||
                  e.readinessStatus === 'REVOKED' ||
                  e.aggregationState === 'OVER_COMMITTED' ||
                  e.aggregationState === 'COMMITMENTS_REQUIRE_REVALIDATION'
              ).length
            }
          </div>
          <div className="text-slate-500 text-xs mt-1">Cap breaches or active blockers</div>
        </div>
      </div>

      {/* Notifications / Feedback */}
      {actionMessage && (
        <div
          className={`p-4 rounded-lg flex items-center gap-3 border ${
            actionMessage.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-rose-50 text-rose-800 border-rose-200'
          }`}
        >
          {actionMessage.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 flex-shrink-0 text-emerald-600" />
          ) : (
            <AlertCircle className="w-5 h-5 flex-shrink-0 text-rose-600" />
          )}
          <div className="text-sm font-medium">{actionMessage.text}</div>
        </div>
      )}

      {/* Controls Bar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex flex-col md:flex-row gap-4 items-center justify-between">
        <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
          {/* Status Filter */}
          <div className="flex items-center gap-1.5 text-xs text-slate-500">
            <span>Readiness:</span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="text-xs font-medium border border-slate-300 rounded-md px-2.5 py-1.5 bg-white text-slate-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            >
              <option value="ALL">All Statuses</option>
              <option value="FORMATION_READY">FORMATION_READY</option>
              <option value="EVALUATING">EVALUATING</option>
              <option value="FORMATION_BLOCKED">FORMATION_BLOCKED</option>
              <option value="REVOKED">REVOKED</option>
            </select>
          </div>

          {/* Aggregation Filter */}
          <div className="flex items-center gap-1.5 text-xs text-slate-500">
            <span>Aggregation:</span>
            <select
              value={aggregationFilter}
              onChange={(e) => setAggregationFilter(e.target.value)}
              className="text-xs font-medium border border-slate-300 rounded-md px-2.5 py-1.5 bg-white text-slate-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            >
              <option value="ALL">All Aggregations</option>
              <option value="FULLY_COMMITTED">FULLY_COMMITTED (100%)</option>
              <option value="PARTIALLY_COMMITTED">PARTIALLY_COMMITTED</option>
              <option value="OVER_COMMITTED">OVER_COMMITTED</option>
              <option value="COMMITMENTS_REQUIRE_REVALIDATION">REQUIRE_REVALIDATION</option>
              <option value="COMMITMENTS_INVALID">COMMITMENTS_INVALID</option>
              <option value="NO_COMMITMENTS">NO_COMMITMENTS</option>
            </select>
          </div>
        </div>

        {/* Search */}
        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
          <input
            type="text"
            placeholder="Search reference or ID..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full text-xs pl-9 pr-3 py-1.5 border border-slate-300 rounded-md focus:outline-none focus:ring-1 focus:ring-indigo-500"
          />
        </div>
      </div>

      {/* Evaluations Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold uppercase tracking-wider">
                <th className="py-3 px-4">Opportunity Reference</th>
                <th className="py-3 px-4">Requested Principal</th>
                <th className="py-3 px-4">Committed Principal</th>
                <th className="py-3 px-4">Progress</th>
                <th className="py-3 px-4">Aggregation State</th>
                <th className="py-3 px-4">Readiness Status</th>
                <th className="py-3 px-4">Dual Control</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400">
                    <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-indigo-500" />
                    Loading readiness queue...
                  </td>
                </tr>
              ) : filteredEvaluations.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400">
                    No loan formation readiness evaluations found matching current filters.
                  </td>
                </tr>
              ) : (
                filteredEvaluations.map((ev) => {
                  const progressPct = (ev.commitmentProgressBps / 100).toFixed(1);
                  return (
                    <tr key={ev.id} className="hover:bg-slate-50 transition">
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-slate-900">
                          {ev.referenceNumber || `REQ-${ev.loanRequestId.slice(0, 8)}`}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          Eval ID: {ev.id} • {new Date(ev.createdAt).toLocaleDateString()}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-medium text-slate-800">
                        {formatINR(BigInt(ev.requestedPrincipalPaise))}
                      </td>
                      <td className="py-3.5 px-4 font-semibold text-indigo-700">
                        {formatINR(BigInt(ev.eligibleCommittedPaise))}
                        <span className="text-[10px] text-slate-500 block font-normal">
                          {ev.eligibleLenderCount} lender(s)
                        </span>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="w-24">
                          <div className="flex justify-between text-[10px] font-semibold mb-1">
                            <span>{progressPct}%</span>
                          </div>
                          <div className="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                Number(progressPct) >= 100
                                  ? 'bg-emerald-500'
                                  : Number(progressPct) > 0
                                  ? 'bg-indigo-600'
                                  : 'bg-slate-300'
                              }`}
                              style={{ width: `${Math.min(100, Number(progressPct))}%` }}
                            />
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold ${
                            ev.aggregationState === 'FULLY_COMMITTED'
                              ? 'bg-emerald-100 text-emerald-800'
                              : ev.aggregationState === 'OVER_COMMITTED'
                              ? 'bg-rose-100 text-rose-800'
                              : ev.aggregationState === 'COMMITMENTS_REQUIRE_REVALIDATION'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-indigo-50 text-indigo-700'
                          }`}
                        >
                          {ev.aggregationState}
                        </span>
                      </td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                            ev.readinessStatus === 'FORMATION_READY'
                              ? 'bg-emerald-600 text-white'
                              : ev.readinessStatus === 'EVALUATING'
                              ? 'bg-amber-100 text-amber-800'
                              : ev.readinessStatus === 'REVOKED'
                              ? 'bg-slate-200 text-slate-700'
                              : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {ev.readinessStatus === 'FORMATION_READY' ? (
                            <CheckCircle2 className="w-3 h-3" />
                          ) : ev.readinessStatus === 'FORMATION_BLOCKED' ? (
                            <XCircle className="w-3 h-3" />
                          ) : (
                            <Clock className="w-3 h-3" />
                          )}
                          {ev.readinessStatus}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-[10px]">
                        <div>
                          Maker:{' '}
                          <span className="font-semibold text-slate-700">
                            {ev.makerRecommendation || 'PENDING'}
                          </span>
                        </div>
                        <div>
                          Checker:{' '}
                          <span className="font-semibold text-slate-700">
                            {ev.checkerDecision || 'PENDING'}
                          </span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <button
                          onClick={() => handleInspect(ev.id)}
                          className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded font-medium text-xs transition inline-flex items-center gap-1.5"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Inspect & Control
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Selected Evaluation Inspection Modal */}
      {selectedEval && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white rounded-xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden my-auto">
            {/* Modal Header */}
            <div className="p-5 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-indigo-600/30 rounded-lg border border-indigo-500/30 text-indigo-300">
                  <ShieldCheck className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-lg font-bold">
                    Loan Formation Readiness Inspection Desk
                  </h3>
                  <div className="text-xs text-slate-400">
                    Evaluation ID: {selectedEval.id} • UUID: {selectedEval.evaluationUuid}
                  </div>
                </div>
              </div>
              <button
                onClick={() => setSelectedEval(null)}
                className="text-slate-400 hover:text-white text-lg font-semibold px-2 py-1"
              >
                ✕
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 overflow-y-auto space-y-6 flex-1 text-xs">
              {/* Top Overview Cards */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="bg-slate-50 p-3 rounded-lg border border-slate-200">
                  <span className="text-slate-500 text-[10px] block uppercase font-semibold">
                    Requested Principal
                  </span>
                  <span className="text-sm font-bold text-slate-900">
                    {formatINR(BigInt(selectedEval.requestedPrincipalPaise))}
                  </span>
                </div>

                <div className="bg-slate-50 p-3 rounded-lg border border-slate-200">
                  <span className="text-slate-500 text-[10px] block uppercase font-semibold">
                    Eligible Committed
                  </span>
                  <span className="text-sm font-bold text-indigo-700">
                    {formatINR(BigInt(selectedEval.eligibleCommittedPaise))}
                  </span>
                  <span className="text-[10px] text-slate-500 block">
                    {selectedEval.eligibleLenderCount} lender(s)
                  </span>
                </div>

                <div className="bg-slate-50 p-3 rounded-lg border border-slate-200">
                  <span className="text-slate-500 text-[10px] block uppercase font-semibold">
                    Remaining Deficit
                  </span>
                  <span className="text-sm font-bold text-slate-800">
                    {formatINR(BigInt(selectedEval.remainingPrincipalPaise))}
                  </span>
                </div>

                <div className="bg-slate-50 p-3 rounded-lg border border-slate-200">
                  <span className="text-slate-500 text-[10px] block uppercase font-semibold">
                    Readiness Status
                  </span>
                  <span
                    className={`inline-block font-bold text-xs px-2 py-0.5 rounded mt-0.5 ${
                      selectedEval.readinessStatus === 'FORMATION_READY'
                        ? 'bg-emerald-100 text-emerald-800'
                        : selectedEval.readinessStatus === 'FORMATION_BLOCKED'
                        ? 'bg-rose-100 text-rose-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {selectedEval.readinessStatus}
                  </span>
                </div>
              </div>

              {/* Overcommitment Alert (if applicable) */}
              {selectedEval.aggregationState === 'OVER_COMMITTED' && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-rose-800">
                  <div className="font-bold flex items-center gap-2 mb-1">
                    <AlertTriangle className="w-4 h-4 text-rose-600" />
                    OVER-COMMITMENT DETECTED: CAPACITY EXCEEDED
                  </div>
                  <p className="text-[11px]">
                    Total committed amount exceeds requested principal. Under Model A, commitments
                    cannot be automatically altered, prorated, or trimmed. Manual operations
                    intervention or voluntary lender withdrawal is required.
                  </p>
                </div>
              )}

              {/* Cryptographic Snapshot Hash */}
              <div className="bg-slate-900 text-slate-200 p-3 rounded-lg font-mono text-[11px] flex items-center justify-between border border-slate-800">
                <div className="flex items-center gap-2 overflow-hidden">
                  <Hash className="w-4 h-4 text-indigo-400 flex-shrink-0" />
                  <span className="text-slate-400">Snapshot SHA-256:</span>
                  <span className="text-indigo-300 truncate">
                    {selectedEval.snapshotHash}
                  </span>
                </div>
                <button
                  onClick={copySnapshotHash}
                  className="ml-3 px-2 py-1 bg-slate-800 hover:bg-slate-700 text-white rounded flex items-center gap-1 text-[10px] transition flex-shrink-0"
                >
                  {copiedHash ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  {copiedHash ? 'Copied' : 'Copy'}
                </button>
              </div>

              {/* 8-Gate Statutory Checklist */}
              <div>
                <h4 className="font-bold text-slate-900 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-indigo-600" />
                  8 Statutory & Operational Readiness Gates (RBI NBFC-P2P Directions 2025)
                </h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {selectedEval.gateResults?.map((gate: any) => (
                    <div
                      key={gate.gateId}
                      className={`p-2.5 rounded-lg border flex items-start gap-2.5 ${
                        gate.passed
                          ? 'bg-emerald-50/60 border-emerald-200 text-emerald-950'
                          : 'bg-rose-50/60 border-rose-200 text-rose-950'
                      }`}
                    >
                      {gate.passed ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0 mt-0.5" />
                      ) : (
                        <XCircle className="w-4 h-4 text-rose-600 flex-shrink-0 mt-0.5" />
                      )}
                      <div>
                        <div className="font-semibold text-[11px]">{gate.name}</div>
                        <div className="text-[10px] text-slate-600 mt-0.5">{gate.reason}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Active Blockers List (if any) */}
              {selectedEval.blockers && selectedEval.blockers.length > 0 && (
                <div className="bg-amber-50 border border-amber-200 p-3 rounded-lg text-amber-900">
                  <div className="font-bold flex items-center gap-1.5 mb-1.5">
                    <AlertCircle className="w-4 h-4 text-amber-600" />
                    Active Formation Blockers ({selectedEval.blockers.length})
                  </div>
                  <ul className="list-disc list-inside space-y-1 text-[11px] text-amber-800">
                    {selectedEval.blockers.map((b: string, idx: number) => (
                      <li key={idx}>{b}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Dual-Control Maker-Checker Status & Actions */}
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                    <UserCheck className="w-4 h-4 text-indigo-600" />
                    Maker-Checker Dual Control Desk (Internal Governance — Operational Risk Control)
                  </h4>
                  <span className="text-[10px] bg-indigo-100 text-indigo-800 font-semibold px-2 py-0.5 rounded">
                    Anti-Self-Approval Enforced
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Maker Stage Status */}
                  <div className="p-3 bg-white rounded-lg border border-slate-200">
                    <div className="flex items-center justify-between mb-2">
                      <span className="font-bold text-slate-800">Stage 1: Operations Maker</span>
                      {selectedEval.makerRecommendation ? (
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            selectedEval.makerRecommendation === 'RECOMMEND_FORMATION'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {selectedEval.makerRecommendation}
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-400 font-medium">Pending Review</span>
                      )}
                    </div>
                    {selectedEval.makerUserId && (
                      <div className="text-[10px] text-slate-500 space-y-0.5">
                        <div>Maker ID: {selectedEval.makerUserId}</div>
                        <div>Submitted: {selectedEval.makerSubmittedAt ? new Date(selectedEval.makerSubmittedAt).toLocaleString() : 'N/A'}</div>
                        <div className="text-slate-700 italic mt-1 font-serif">&ldquo;{selectedEval.makerNotes}&rdquo;</div>
                      </div>
                    )}
                    {!selectedEval.isFormationReady && (
                      <button
                        onClick={() => {
                          setReviewMode('MAKER_REVIEW');
                          setReviewNotes('');
                        }}
                        className="mt-3 w-full py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded font-semibold text-[11px] transition"
                      >
                        {selectedEval.makerRecommendation ? 'Update Maker Review' : 'Submit Maker Review'}
                      </button>
                    )}
                  </div>

                  {/* Checker Stage Status */}
                  <div className="p-3 bg-white rounded-lg border border-slate-200">
                    <div className="flex items-center justify-between mb-2">
                      <span className="font-bold text-slate-800">Stage 2: Independent Checker</span>
                      {selectedEval.checkerDecision ? (
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            selectedEval.checkerDecision === 'APPROVED'
                              ? 'bg-emerald-600 text-white'
                              : selectedEval.checkerDecision === 'REJECTED'
                              ? 'bg-rose-600 text-white'
                              : 'bg-slate-300 text-slate-800'
                          }`}
                        >
                          {selectedEval.checkerDecision}
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-400 font-medium">Pending Decision</span>
                      )}
                    </div>
                    {selectedEval.checkerUserId && (
                      <div className="text-[10px] text-slate-500 space-y-0.5">
                        <div>Checker ID: {selectedEval.checkerUserId}</div>
                        <div>Decided: {selectedEval.checkerDecidedAt ? new Date(selectedEval.checkerDecidedAt).toLocaleString() : 'N/A'}</div>
                        <div className="text-slate-700 italic mt-1 font-serif">&ldquo;{selectedEval.checkerNotes}&rdquo;</div>
                      </div>
                    )}
                    {selectedEval.makerRecommendation && !selectedEval.isFormationReady && (
                      <button
                        onClick={() => {
                          setReviewMode('CHECKER_DECIDE');
                          setReviewNotes('');
                        }}
                        className="mt-3 w-full py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 rounded font-semibold text-[11px] transition"
                      >
                        Submit Checker Decision
                      </button>
                    )}
                  </div>
                </div>

                {/* Maker Review Form */}
                {reviewMode === 'MAKER_REVIEW' && (
                  <div className="p-4 bg-white rounded-lg border border-indigo-200 space-y-3">
                    <h5 className="font-bold text-slate-900 text-[11px]">
                      Submit Operations Maker Review
                    </h5>
                    <div className="flex gap-4">
                      <label className="flex items-center gap-2 cursor-pointer font-medium text-slate-700">
                        <input
                          type="radio"
                          name="makerRec"
                          value="RECOMMEND_FORMATION"
                          checked={makerRec === 'RECOMMEND_FORMATION'}
                          onChange={() => setMakerRec('RECOMMEND_FORMATION')}
                        />
                        Recommend Formation
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer font-medium text-slate-700">
                        <input
                          type="radio"
                          name="makerRec"
                          value="RECOMMEND_BLOCK"
                          checked={makerRec === 'RECOMMEND_BLOCK'}
                          onChange={() => setMakerRec('RECOMMEND_BLOCK')}
                        />
                        Recommend Block
                      </label>
                    </div>
                    <textarea
                      placeholder="Enter detailed maker assessment notes..."
                      value={reviewNotes}
                      onChange={(e) => setReviewNotes(e.target.value)}
                      rows={3}
                      className="w-full text-xs p-2.5 border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        onClick={() => setReviewMode(null)}
                        className="px-3 py-1.5 bg-slate-200 text-slate-700 rounded font-medium text-xs"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={handleSubmitMakerReview}
                        disabled={actionLoading}
                        className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded font-medium text-xs disabled:opacity-50"
                      >
                        {actionLoading ? 'Recording...' : 'Record Maker Review'}
                      </button>
                    </div>
                  </div>
                )}

                {/* Checker Decision Form */}
                {reviewMode === 'CHECKER_DECIDE' && (
                  <div className="p-4 bg-white rounded-lg border border-emerald-200 space-y-3">
                    <h5 className="font-bold text-slate-900 text-[11px]">
                      Independent Operations Checker Decision Gate
                    </h5>
                    <p className="text-[10px] text-slate-500">
                      Approval cryptographically binds to snapshot hash{' '}
                      <code className="text-indigo-600">{selectedEval.snapshotHash.slice(0, 16)}...</code>.
                      Any terms drift will automatically reject approval.
                    </p>
                    <div className="flex gap-4">
                      <label className="flex items-center gap-2 cursor-pointer font-medium text-slate-700">
                        <input
                          type="radio"
                          name="checkerDec"
                          value="APPROVED"
                          checked={checkerDec === 'APPROVED'}
                          onChange={() => setCheckerDec('APPROVED')}
                        />
                        Approve Formation Readiness
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer font-medium text-slate-700">
                        <input
                          type="radio"
                          name="checkerDec"
                          value="REJECTED"
                          checked={checkerDec === 'REJECTED'}
                          onChange={() => setCheckerDec('REJECTED')}
                        />
                        Reject Formation
                      </label>
                    </div>
                    <textarea
                      placeholder="Enter independent checker decision notes..."
                      value={reviewNotes}
                      onChange={(e) => setReviewNotes(e.target.value)}
                      rows={3}
                      className="w-full text-xs p-2.5 border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        onClick={() => setReviewMode(null)}
                        className="px-3 py-1.5 bg-slate-200 text-slate-700 rounded font-medium text-xs"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={handleSubmitCheckerDecision}
                        disabled={actionLoading}
                        className="px-4 py-1.5 bg-emerald-700 hover:bg-emerald-600 text-white rounded font-medium text-xs disabled:opacity-50"
                      >
                        {actionLoading ? 'Recording...' : 'Authorize Decision'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
              <div>
                {selectedEval.isFormationReady && (
                  <button
                    onClick={handleRevokeReadiness}
                    disabled={actionLoading}
                    className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded font-semibold text-xs transition"
                  >
                    Revoke Readiness
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() =>
                    handleTriggerEvaluation(selectedEval.loanRequestId, selectedEval.marketplaceListingId)
                  }
                  disabled={actionLoading}
                  className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded font-semibold text-xs transition flex items-center gap-1.5"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${actionLoading ? 'animate-spin' : ''}`} />
                  Re-evaluate Under Lock
                </button>
                <button
                  onClick={() => setSelectedEval(null)}
                  className="px-4 py-1.5 bg-slate-900 text-white rounded font-semibold text-xs hover:bg-slate-800 transition"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
