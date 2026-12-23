'use client';
import { apiError } from '@/lib/client/api-error';
import { useI18n } from '@/lib/i18n/client';
import { SelectField } from '@/components/ui/SelectField';

// =============================================================================
// Bankscart Lender Support & Grievance Redressal Portal
// Route: /lender/support
// Phase 20: Complete Lender Portal Modernization
// Regulatory: RBI NBFC-P2P Master Directions 2025 Paragraphs 51 & 53
// =============================================================================

import { formatIndiaDate, statusLabel } from '@/lib/ui/format';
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
import { RulesDisclosure } from '@/components/ui/RulesDisclosure';
import { GrievanceThread } from '@/components/grievance/GrievanceThread';

export default function LenderSupportPage() {
  const { tp } = useI18n();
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
        throw apiError(data, "Couldn't send your request. Please try again.");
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
        title={tp('Help and complaints')}
        description={tp('Ask a question or raise a complaint.')}
        badge={
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-100 text-indigo-800 dark:bg-indigo-950/80 dark:text-indigo-300">
            <HelpCircle className="w-3 h-3" /> {tp('Dedicated Lender Desk')}
          </span>
        }
        actions={
          <button type="button"
            onClick={fetchTickets}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            title={tp('Refresh')}
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        }
      />


      {/* Ticket form and how complaints are handled */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Support Ticket Form */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-2xs">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <Mail className="w-4 h-4 text-[var(--bkc-primary)]" />
            {tp('Submit Grievance / Support Ticket')}
          </h2>

          {submittedTicket && (
            <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 space-y-1">
              <div className="flex items-center gap-2 font-bold">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span>{tp('Ticket Logged:')} {submittedTicket.ticketNumber || submittedTicket.ticket_number || submittedTicket.id}</span>
              </div>
              <p>{tp('We have your request. We aim to reply within 48 hours and must resolve it within 30 calendar days.')}</p>
            </div>
          )}

          {submitError && (
            <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{submitError}</span>
            </div>
          )}

          <form onSubmit={handleSubmitTicket} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="ls-cat" className="block text-xs font-semibold text-[var(--bkc-ink)] mb-1.5">{tp('Inquiry Category')}</label>
                <SelectField
                  id="ls-cat"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  <option value="ESCROW_DISBURSEMENT">{tp('Commitments, escrow and payouts to borrowers')}</option>
                  <option value="REPAYMENT_ALLOCATION">{tp('Repayments and my share')}</option>
                  <option value="KYC_VERIFICATION">{tp("KYC, PAN & CA Certificate Verification")}</option>
                  <option value="DISPUTED_CHARGES">{tp('Fees and charges')}</option>
                  <option value="DATA_PRIVACY_DPDP">{tp("My data and consents (DPDP Act 2023)")}</option>
                  <option value="UNAUTHORIZED_DISCLOSURE">{tp('Unauthorized Disclosure Concern')}</option>
                  <option value="OTHER">{tp('General Operational Inquiry')}</option>
                </SelectField>
              </div>
              <div>
                <label htmlFor="ls-pri" className="block text-xs font-semibold text-[var(--bkc-ink)] mb-1.5">{tp('Priority')}</label>
                <SelectField
                  id="ls-pri"
                  value={priority}
                  onChange={(e) => setPriority(e.target.value)}
                >
                  <option value="NORMAL">{tp('Normal')}</option>
                  <option value="HIGH">{tp('High')}</option>
                  <option value="URGENT">{tp('Urgent')}</option>
                </SelectField>
              </div>
            </div>

            <div>
              <label htmlFor="ls-sub" className="block text-xs font-semibold text-[var(--bkc-ink)] mb-1.5">{tp('Subject')}</label>
              <input
                id="ls-sub"
                type="text"
                placeholder={tp('Brief summary of your inquiry')}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                required
                className="w-full min-h-[42px] px-3.5 py-2 text-sm rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] text-[var(--bkc-ink)] shadow-[0_1px_2px_rgba(11,31,58,0.04)]"
              />
            </div>

            <div>
              <label htmlFor="ls-desc" className="block text-xs font-semibold text-[var(--bkc-ink)] mb-1.5">{tp('Detailed Description')}</label>
              <textarea
                id="ls-desc"
                rows={4}
                placeholder={tp('Provide complete details including commitment UUID, agreement number, or UDIN reference...')}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                required
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] text-[var(--bkc-ink)] shadow-[0_1px_2px_rgba(11,31,58,0.04)]"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 rounded-lg text-xs font-bold bg-[var(--bkc-primary)] text-white hover:bg-[var(--bkc-primary-hover)] transition-colors shadow-2xs flex items-center justify-center gap-2 disabled:opacity-50"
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
            {tp('How we handle complaints')}
          </h2>

          <div className="space-y-3 text-sm text-ink-soft dark:text-slate-400 leading-relaxed">
            <p>
              {tp('We resolve every complaint within')} <strong>{tp('30 days')}</strong> {tp('and aim to acknowledge it within 48 hours. If you are not satisfied, you can escalate it.')}
            </p>
            <RulesDisclosure title={tp('View the complaint rules')}>
              <h3>{tp('Grievance Redressal Officer')}</h3>
              <ul>
                <li>{tp('Name: to be appointed by the board once Bankscart is registered with the RBI.')}</li>
                <li>{tp('Email and phone: not published yet. Please raise a ticket on this page.')}</li>
                <li>{tp('Address: to be published when the officer is appointed.')}</li>
              </ul>
              <h3>{tp("Resolution within 1 month (para 51)")}</h3>
              <p>
                RBI rules (para 51 of the NBFC-P2P Master Directions 2025) require every complaint to be resolved within 1 month (30
                calendar days). The 48-hour acknowledgement is our own target, not yet board-approved and not a legal deadline.
              </p>
              <h3>{tp("RBI Ombudsman (para 53)")}</h3>
              <p>
                {tp('If your complaint is not resolved within 30 calendar days, you can take it to the Reserve Bank - Integrated Ombudsman Scheme, 2021. This becomes available once Bankscart receives its NBFC-P2P Certificate of Registration.')}
              </p>
            </RulesDisclosure>
          </div>
        </div>
      </div>

      {/* Logged Tickets Register */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3 shadow-2xs">
        <h3 className="text-xs font-bold text-slate-500 flex items-center gap-2">
          <Clock className="w-4 h-4 text-[var(--bkc-primary)]" />
          My Logged Grievance Tickets ({tickets.length})
        </h3>
        {loadingTickets ? (
          <p className="text-xs text-[var(--bkc-muted)]">{tp('Loading grievance history...')}</p>
        ) : tickets.length === 0 ? (
          <p className="text-xs text-[var(--bkc-muted)] py-4 text-center">{tp('No grievance tickets logged yet.')}</p>
        ) : (
          <div className="space-y-2 text-xs">
            {tickets.map((t) => (
              <div
                key={t.id}
                className="p-3.5 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-slate-700 dark:text-slate-300">
                        #{t.ticket_number || t.id}
                      </span>
                      <span className="font-bold text-slate-900 dark:text-white">{t.subject}</span>
                    </div>
                    <span className="text-xs text-slate-500 block mt-0.5">
                      {statusLabel(t.category)} • Priority: {statusLabel(t.priority)} • {t.created_at ? formatIndiaDate(t.created_at) : ''}
                    </span>
                  </div>
                  <span className="shrink-0 px-2 py-0.5 rounded-full text-xs font-bold bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300">
                    {statusLabel(t.status)}
                  </span>
                </div>
                <GrievanceThread
                  ticketId={String(t.id)}
                  status={t.status}
                  resolutionSummary={t.resolution_summary}
                  mode="customer"
                  onReopened={fetchTickets}
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
