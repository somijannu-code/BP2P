'use client';

// =============================================================================
// Bankscart Lender Support & Grievance Redressal Portal
// Route: /lender/support
// Phase 20: Complete Lender Portal Modernization
// Regulatory: RBI NBFC-P2P Master Directions 2025 Paragraphs 51 & 53
// =============================================================================

import React, { useState, useEffect } from 'react';
import {
  LenderPageHeader,
  getLenderCsrfHeaders,
} from '@/components/lender/LenderComponents';
import {
  HelpCircle,
  Mail,
  ShieldCheck,
  Send,
  CheckCircle2,
  AlertTriangle,
  Clock,
  RefreshCw,
} from 'lucide-react';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

export default function LenderSupportPage() {
  const [tickets, setTickets] = useState<any[]>([]);
  const [loadingTickets, setLoadingTickets] = useState<boolean>(true);
  const [subject, setSubject] = useState<string>('');
  const [category, setCategory] = useState<string>('ESCROW_DISBURSEMENT');
  const [priority, setPriority] = useState<string>('NORMAL');
  const [description, setDescription] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [submittedTicket, setSubmittedTicket] = useState<any | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const fetchTicketsRequest = () => {
    fetch('/api/v1/compliance/grievances', { credentials: 'same-origin' })
      .then((res) => res.json())
      .then((data) => {
        if (data.success) {
          setTickets(data.tickets || []);
        }
      })
      .catch(() => {})
      .finally(() => setLoadingTickets(false));
  };
  const fetchTickets = () => {
    setLoadingTickets(true);
    return fetchTicketsRequest();
  };

  useEffect(() => {
    fetchTicketsRequest();
  }, []);

  const handleSubmitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setSubmitError(null);
    setSubmittedTicket(null);

    try {
      const res = await fetch('/api/v1/compliance/grievances', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getLenderCsrfHeaders(),
        },
        credentials: 'same-origin',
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
        throw new Error(data.error || "Couldn't send your request. Please try again.");
      }

      setSubmittedTicket(data.ticket);
      setSubject('');
      setDescription('');
      fetchTickets();
    } catch (err: any) {
      setSubmitError(friendlyErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <LenderPageHeader
        title="Help and complaints"
        description="Ask a question or raise a complaint. We reply within the time limits RBI sets, and you can escalate if you are not satisfied."
        badge={
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-100 text-indigo-800 dark:bg-indigo-950/80 dark:text-indigo-300">
            <HelpCircle className="w-3 h-3" /> Dedicated Lender Desk
          </span>
        }
        actions={
          <button
            onClick={fetchTickets}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            title="Refresh"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        }
        breadcrumbs={[{ label: 'Help and complaints' }]}
      />


      {/* Ticket form and how complaints are handled */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Support Ticket Form */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-2xs">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <Mail className="w-4 h-4 text-indigo-600" />
            Submit Grievance / Support Ticket
          </h2>

          {submittedTicket && (
            <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 space-y-1">
              <div className="flex items-center gap-2 font-bold">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span>Ticket Logged: {submittedTicket.ticketNumber || submittedTicket.ticket_number || submittedTicket.id}</span>
              </div>
              <p>We have your request. We aim to reply within 48 hours and must resolve it within 30 calendar days.</p>
            </div>
          )}

          {submitError && (
            <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{submitError}</span>
            </div>
          )}

          <form onSubmit={handleSubmitTicket} className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1">Inquiry Category</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                >
                  <option value="ESCROW_DISBURSEMENT">Commitments, escrow and payouts to borrowers</option>
                  <option value="REPAYMENT_ALLOCATION">Repayments and my share</option>
                  <option value="KYC_VERIFICATION">KYC, PAN & CA Certificate Verification</option>
                  <option value="DISPUTED_CHARGES">Fees and charges</option>
                  <option value="DATA_PRIVACY_DPDP">My data and consents (DPDP Act 2023)</option>
                  <option value="UNAUTHORIZED_DISCLOSURE">Unauthorized Disclosure Concern</option>
                  <option value="OTHER">General Operational Inquiry</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1">Priority</label>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                >
                  <option value="NORMAL">Normal</option>
                  <option value="HIGH">High</option>
                  <option value="URGENT">Urgent</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-500 mb-1">Subject</label>
              <input
                type="text"
                placeholder="Brief summary of your inquiry"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                required
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-500 mb-1">Detailed Description</label>
              <textarea
                rows={4}
                placeholder="Provide complete details including commitment UUID, agreement number, or UDIN reference..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                required
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 rounded-lg text-xs font-bold bg-indigo-600 text-white hover:bg-indigo-700 transition-colors shadow-2xs flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              {submitting ? 'Submitting Ticket...' : 'Submit Grievance Ticket'}
            </button>
          </form>
        </div>

        {/* Canonical Grievance Disclosures */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-2xs">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            How we handle complaints
          </h2>

          <div className="space-y-3 text-sm text-ink-soft dark:text-slate-400 leading-relaxed">
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 space-y-2">
              <span className="font-bold text-slate-800 dark:text-slate-200 block">
                Grievance Redressal Officer
              </span>
              <div className="space-y-1 text-sm">
                <p>
                  <strong>Name:</strong> To be appointed by the board once Bankscart is registered with the RBI
                </p>
                <p>
                  <strong>Email:</strong> Not published yet. Please raise a ticket on this page.
                </p>
                <p>
                  <strong>Phone:</strong> Not available yet (sandbox)
                </p>
                <p>
                  <strong>Address:</strong> To be published when the officer is appointed
                </p>
              </div>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 space-y-1">
              <span className="font-bold text-slate-800 dark:text-slate-200 block">
                We resolve every complaint within 1 month (RBI para 51)
              </span>
              <p>
                RBI rules (para 51 of the NBFC-P2P Master Directions 2025) require every complaint to be resolved within{' '}
                <strong>1 month (30 calendar days)</strong>. We aim to acknowledge it within <strong>48 hours</strong>; that is our own
                target, not yet board-approved and not a legal deadline.
              </p>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 space-y-1">
              <span className="font-bold text-slate-800 dark:text-slate-200 block">
                If you are not satisfied: RBI Ombudsman (RBI para 53)
              </span>
              <p>
                If your complaint is not resolved within 30 calendar days, you can take it to the RBI Integrated Ombudsman (Reserve
                Bank - Integrated Ombudsman Scheme, 2021; RBI para 53). This becomes available once Bankscart receives its NBFC-P2P
                Certificate of Registration.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Logged Tickets Register */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3 shadow-2xs">
        <h3 className="text-xs font-bold text-slate-500 flex items-center gap-2">
          <Clock className="w-4 h-4 text-indigo-600" />
          My Logged Grievance Tickets ({tickets.length})
        </h3>
        {loadingTickets ? (
          <p className="text-xs text-slate-400">Loading grievance history...</p>
        ) : tickets.length === 0 ? (
          <p className="text-xs text-slate-400 py-4 text-center">No grievance tickets logged yet.</p>
        ) : (
          <div className="space-y-2 text-xs">
            {tickets.map((t) => (
              <div
                key={t.id}
                className="p-3.5 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex items-center justify-between"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-slate-700 dark:text-slate-300">
                      #{t.ticket_number || t.id}
                    </span>
                    <span className="font-bold text-slate-900 dark:text-white">{t.subject}</span>
                  </div>
                  <span className="text-xs text-slate-500 block mt-0.5">
                    {t.category} • Priority: {t.priority} • {t.created_at ? new Date(t.created_at).toLocaleDateString() : ''}
                  </span>
                </div>
                <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300">
                  {t.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
