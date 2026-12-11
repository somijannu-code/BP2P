'use client';

// =============================================================================
// Bankscart Borrower Support & Grievance Redressal Center
// Phase 19: Complete Borrower Portal Modernization
// In accordance with RBI Master Directions on Grievance Redressal & Fair Practices Code
// =============================================================================

import React, { useState, useEffect } from 'react';
import {
  BorrowerPageHeader,
  FormSection,
  ErrorState,
} from '@/components/borrower/BorrowerComponents';
import {
  HelpCircle,
  ShieldCheck,
  Send,
  FileText,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Mail,
  Phone,
  MapPin,
  ExternalLink,
  RefreshCw,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

interface GrievanceTicket {
  id: string | number;
  ticket_number?: string;
  category: string;
  subject: string;
  status: string;
  created_at: string;
}

export default function BorrowerSupportPage() {
  const [tickets, setTickets] = useState<GrievanceTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Form
  const [category, setCategory] = useState('REPAYMENT_ISSUE');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState('NORMAL');

  // FAQ state
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const fetchTicketsRequest = () => {
    return Promise.resolve()
      .then(async () => {
      const res = await fetch('/api/v1/compliance/grievances', { credentials: 'same-origin' });
      const data = await res.json();
      if (res.ok && data.success) {
        setTickets(data.tickets || []);
      }
    })
      .catch(() => {
      // Non-critical
    })
      .finally(() => {
      setLoading(false);
    });
  };
  const fetchTickets = () => {
    setLoading(true);
    return fetchTicketsRequest();
  };

  useEffect(() => {
    fetchTicketsRequest();
  }, []);

  const handleSubmitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !description.trim()) {
      setError('Subject and description are required.');
      return;
    }

    setSubmitting(true);
    setError(null);
    setSuccessMessage(null);

    try {
      const res = await fetch('/api/v1/compliance/grievances', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'SUBMIT',
          category,
          subject,
          description,
          priority,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to submit grievance ticket.');
      }

      setSuccessMessage('Your support ticket has been logged and assigned an official tracking reference.');
      setSubject('');
      setDescription('');
      await fetchTickets();
      setTimeout(() => setSuccessMessage(null), 6000);
    } catch (err: any) {
      setError(friendlyErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const FAQS = [
    {
      q: 'How does Bankscart Model A marketplace lending work?',
      a: 'Bankscart operates strictly as a peer-to-peer intermediary under RBI Model A. We do not lend our own capital or provide guarantees. Your loan request is published to individual verified lenders who manually evaluate your profile and contribute commitments. Once 100% committed, funds are disbursed from the escrow account.',
    },
    {
      q: 'How are my monthly repayments processed?',
      a: 'Repayments are deducted on your due date via automated eNACH/NACH mandate from your registered bank account into the Trustee Escrow Account. From there, funds are proportionately distributed to individual lenders who funded your loan.',
    },
    {
      q: 'When is my loan reported to Credit Information Companies (CIBIL)?',
      a: 'Per RBI NBFC Credit Information Reporting Directions, your account status and repayment history are reported on a fortnightly and monthly basis to all four authorized credit bureaus (TransUnion CIBIL, Equifax, Experian, CRIF High Mark). Timely payments positively build your credit score.',
    },
    {
      q: 'What is the escalation matrix if my grievance is not resolved?',
      a: 'Per RBI NBFC-P2P Master Directions 2025 Paragraph 51, the statutory maximum disposal deadline for customer grievances is 30 calendar days (1 month). Bankscart aims to acknowledge grievances within 48 hours (an internal target, not yet board-approved). If unresolved after 30 days, escalation to the Reserve Bank - Integrated Ombudsman Scheme, 2021 (RB-IOS 2021) at https://cms.rbi.org.in applies upon formal entity Certificate of Registration (CoR) grant under Paragraph 53.',
    },
  ];

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <BorrowerPageHeader
        title="Grievance Redressal & Help Center"
        description="Statutory customer support, escalation matrix, and regulatory complaints management under RBI Fair Practices Code."
        breadcrumbs={[{ label: 'Support & Grievances' }]}
      />

      {successMessage && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-lg text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          <span>{successMessage}</span>
        </div>
      )}

      {error && <ErrorState title="Submission Error" message={error} />}

      {/* Statutory GRO Governance Card */}
      <div className="p-5 bg-gradient-to-r from-slate-900 to-blue-950 text-white rounded-xl shadow-md space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-emerald-400" />
            <h3 className="text-base font-bold">Principal Grievance Redressal Officer (GRO)</h3>
          </div>
          <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
            Pending Board Appointment upon CoR Grant
          </span>
        </div>
        <p className="text-xs text-slate-300 leading-relaxed">
          Pursuant to Paragraphs 51–53 of RBI Master Directions for NBFC-P2P platforms, participants have the statutory right to transparent and time-bound grievance resolution. Official personal designations and dedicated helpline infrastructure will be formally notified upon Certificate of Registration (CoR) issuance.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 text-xs border-t border-slate-800">
          <div className="flex items-center gap-2">
            <Mail className="w-4 h-4 text-blue-400 shrink-0" />
            <div>
              <span className="text-[10px] text-slate-400 uppercase font-semibold block">Official Mailbox</span>
              <span className="font-semibold">Not yet published. Please raise a ticket on this page.</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Phone className="w-4 h-4 text-emerald-400 shrink-0" />
            <div>
              <span className="text-[10px] text-slate-400 uppercase font-semibold block">Telephone</span>
              <span className="font-semibold">Pending Telecom Allocation (Sandbox)</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-amber-400 shrink-0" />
            <div>
              <span className="text-[10px] text-slate-400 uppercase font-semibold block">Statutory Resolution SLA</span>
              <span className="font-semibold">Max 30 Days (RBI Para 51)</span>
            </div>
          </div>
        </div>

        <div className="text-[11px] text-slate-400 border-t border-slate-800/80 pt-2 flex flex-col sm:flex-row justify-between gap-2">
          <span><strong>Internal Policy Acknowledgment:</strong> 48 hours (internal target, not yet board-approved)</span>
          <span><strong>Ombudsman Scheme (RB-IOS):</strong> Contingent on CoR Grant & RBI Notification (Para 53)</span>
        </div>
      </div>

      {/* Log a Ticket Form */}
      <FormSection
        title="Submit Support Request / Grievance Ticket"
        description="Log an inquiry or service complaint. You will receive an official ticket reference for tracking."
      >
        <form onSubmit={handleSubmitTicket} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
              >
                <option value="REPAYMENT_ISSUE">Repayment & EMI Allocation</option>
                <option value="LOAN_APPLICATION">Loan Application / Underwriting</option>
                <option value="DISBURSEMENT">Disbursement & Escrow Status</option>
                <option value="KYC_VERIFICATION">KYC & Document Verification</option>
                <option value="CREDIT_BUREAU">Credit Bureau / CIBIL Reporting</option>
                <option value="TECHNICAL_SUPPORT">Portal Access & Technical</option>
                <option value="OTHER">General Inquiry</option>
              </select>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                Priority
              </label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
              >
                <option value="NORMAL">Normal</option>
                <option value="URGENT">Urgent (Overdue EMI / Disbursement block)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
              Subject Summary *
            </label>
            <input
              type="text"
              placeholder="e.g. Clarification regarding EMI deduction date on Loan #1002"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
              Detailed Description *
            </label>
            <textarea
              rows={4}
              placeholder="Please provide details, relevant loan reference numbers, or transaction IDs..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
            />
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-6 py-2.5 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white shadow-xs transition-colors"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{submitting ? 'Submitting...' : 'Submit Support Ticket'}</span>
            </button>
          </div>
        </form>
      </FormSection>

      {/* Past Tickets */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-xs space-y-3">
        <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-2">
          <Clock className="w-4 h-4 text-blue-600" />
          <span>My Support Tickets ({tickets.length})</span>
        </h4>

        {tickets.length === 0 ? (
          <p className="text-xs text-slate-400 py-3 text-center">
            No active or past support tickets found.
          </p>
        ) : (
          <div className="space-y-2">
            {tickets.map((t) => (
              <div
                key={t.id}
                className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 flex items-center justify-between text-xs"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-slate-700 dark:text-slate-300">
                      #{t.ticket_number || `TICK-${t.id}`}
                    </span>
                    <span className="font-bold text-slate-900 dark:text-white">{t.subject}</span>
                  </div>
                  <span className="text-[11px] text-slate-400 block mt-0.5">
                    Category: {t.category.replace(/_/g, ' ')} • Submitted{' '}
                    {new Date(t.created_at).toLocaleDateString('en-IN', {
                      day: '2-digit',
                      month: 'short',
                    })}
                  </span>
                </div>

                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    t.status === 'RESOLVED'
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                      : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                  }`}
                >
                  {t.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Frequently Asked Questions */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-xs space-y-4">
        <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-2">
          <HelpCircle className="w-4 h-4 text-blue-600" />
          <span>Frequently Asked Questions</span>
        </h4>

        <div className="space-y-2">
          {FAQS.map((faq, idx) => {
            const isOpen = openFaq === idx;
            return (
              <div
                key={idx}
                className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setOpenFaq(isOpen ? null : idx)}
                  className="w-full p-3.5 text-left text-xs font-bold text-slate-900 dark:text-white bg-slate-50/50 dark:bg-slate-900/40 flex items-center justify-between gap-3 hover:bg-slate-100/60 dark:hover:bg-slate-800/50 transition-colors"
                >
                  <span>{faq.q}</span>
                  {isOpen ? (
                    <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                  )}
                </button>
                {isOpen && (
                  <div className="p-3.5 text-xs text-slate-600 dark:text-slate-400 bg-white dark:bg-[#111827] leading-relaxed border-t border-slate-200 dark:border-slate-800">
                    {faq.a}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
