'use client';
import { apiError } from '@/lib/client/api-error';
import { useI18n } from '@/lib/i18n/client';
import { SelectField } from '@/components/ui/SelectField';

// =============================================================================
// Bankscart borrower help and complaints — Route: /borrower/support
// Phase 19; Phase 66: the request form comes first; every grievance-redressal detail required by the
// RBI NBFC-P2P Directions (paras 51–53) and the Fair Practices Code is kept, in a tidy block below.
// =============================================================================

import { RulesDisclosure } from '@/components/ui/RulesDisclosure';
import { GrievanceThread } from '@/components/grievance/GrievanceThread';
import React, { useState, useEffect } from 'react';
import {
  BorrowerPageHeader,
  FormSection,
  ErrorState,
} from '@/components/borrower/BorrowerComponents';
import { ShieldCheck, Send, Clock, CheckCircle2, Mail, Phone, ChevronDown, ChevronUp } from 'lucide-react';
import { humanizeCode, formatIndiaDate } from '@/lib/ui/format';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { csrfHeaders } from '@/lib/client/csrf-headers';

interface GrievanceTicket {
  id: string | number;
  ticket_number?: string;
  category: string;
  subject: string;
  status: string;
  resolution_summary?: string | null;
  created_at: string;
}

export default function BorrowerSupportPage() {
  const { tp } = useI18n();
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
      setError('Add a subject and describe the problem so we can help.');
      return;
    }

    setSubmitting(true);
    setError(null);
    setSuccessMessage(null);

    try {
      const res = await fetch('/api/v1/compliance/grievances', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...csrfHeaders() },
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
        throw apiError(data, 'Failed to submit grievance ticket.');
      }

      setSuccessMessage('Request sent. You will find it below with its reference number.');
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
      q: 'How does lending on Bankscart work?',
      a: 'Bankscart is a peer-to-peer platform. We do not lend our own money or guarantee loans. Your loan request is shown to verified individual lenders, and each one decides for themselves whether to fund part of it. Once your request is fully funded, the money is paid out to you from the escrow account.',
    },
    {
      q: 'How do I pay my EMIs?',
      a: "You pay each EMI into the Borrowers' escrow account, a bank account held by a trustee rather than by Bankscart. From there, the money is passed to each lender who funded your loan, in proportion to what they lent.",
    },
    {
      q: 'Is my loan reported to credit bureaus?',
      a: 'Yes. Your account status and repayment history are reported to the four credit bureaus (TransUnion CIBIL, Equifax, Experian and CRIF High Mark). Paying on time helps your credit score.',
    },
    {
      q: 'What if my complaint is not resolved?',
      a: 'We resolve every complaint within 30 days and aim to acknowledge it within 48 hours. If it is still unresolved after 30 days, you can escalate it to the RBI Ombudsman at https://cms.rbi.org.in once Bankscart is registered.',
    },
  ];

  const field = 'w-full min-h-[42px] px-3.5 py-2 text-sm rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] text-[var(--bkc-ink)] shadow-[0_1px_2px_rgba(11,31,58,0.04)]';
  const label = 'text-xs font-semibold text-[var(--bkc-ink)] block mb-1.5';

  return (
    <div className="max-w-3xl space-y-6">
      <BorrowerPageHeader
        title={tp('Help and complaints')}
        description={tp('Ask a question or raise a complaint. Every request gets a reference number so you can follow it.')}
      />

      {successMessage && (
        <div role="status" className="p-3 bg-credit-soft border border-credit/20 rounded-lg text-sm text-credit flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
          <span>{successMessage}</span>
        </div>
      )}

      {error && <ErrorState title={tp('We couldn\'t send your request')} message={error} />}

      <FormSection title={tp('Raise a request')} description={tp('Tell us what happened. Include a loan or payment reference if you have one.')}>
        <form onSubmit={handleSubmitTicket} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="ticket-category" className={label}>{tp('What is it about?')}</label>
              <SelectField id="ticket-category" value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="REPAYMENT_ISSUE">{tp('EMIs and repayments')}</option>
                <option value="LOAN_APPLICATION">{tp('My loan application')}</option>
                <option value="DISBURSEMENT">{tp('Loan payout')}</option>
                <option value="KYC_VERIFICATION">{tp('Identity check and documents')}</option>
                <option value="CREDIT_BUREAU">{tp('Credit bureau reporting')}</option>
                <option value="TECHNICAL_SUPPORT">{tp('Signing in or using the site')}</option>
                <option value="OTHER">{tp('Something else')}</option>
              </SelectField>
            </div>

            <div>
              <label htmlFor="ticket-priority" className={label}>{tp('How urgent is it?')}</label>
              <SelectField id="ticket-priority" value={priority} onChange={(e) => setPriority(e.target.value)}>
                <option value="NORMAL">{tp('Normal')}</option>
                <option value="URGENT">{tp("Urgent (overdue EMI or payout blocked)")}</option>
              </SelectField>
            </div>
          </div>

          <div>
            <label htmlFor="ticket-subject" className={label}>{tp('Subject')}</label>
            <input
              id="ticket-subject"
              type="text"
              required
              placeholder={tp('For example: EMI taken twice this month')}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className={field}
            />
          </div>

          <div>
            <label htmlFor="ticket-description" className={label}>{tp('What happened?')}</label>
            <textarea
              id="ticket-description"
              rows={4}
              required
              placeholder={tp('Describe the problem and add any loan or transaction reference.')}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className={field}
            />
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg text-sm font-semibold bg-brand-600 hover:bg-brand-700 text-white transition-colors disabled:opacity-60"
            >
              <Send className="w-4 h-4" aria-hidden="true" />
              <span>{submitting ? 'Sending…' : 'Send request'}</span>
            </button>
          </div>
        </form>
      </FormSection>

      <section aria-labelledby="my-requests" className="space-y-3">
        <h2 id="my-requests" className="text-lg font-semibold text-ink dark:text-white">{tp('Your requests')}</h2>
        {loading ? (
          <p className="text-sm text-ink-muted">{tp('Loading…')}</p>
        ) : tickets.length === 0 ? (
          <p className="text-sm text-ink-muted">{tp("You haven't raised any requests.")}</p>
        ) : (
          <ul className="divide-y divide-rule dark:divide-slate-800 rounded-xl border border-rule dark:border-slate-800 bg-white dark:bg-[#111827]">
            {tickets.map((t) => (
              <li key={t.id} className="p-4 space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-ink dark:text-white truncate">{t.subject}</p>
                    <p className="text-xs text-ink-muted">
                      {tp('Ref.')} {t.ticket_number || `TICK-${t.id}`} · {humanizeCode(t.category)} {tp('· Raised')}{' '}
                      {formatIndiaDate(t.created_at)}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 text-xs font-medium px-2 py-0.5 rounded-full ${
                      t.status === 'RESOLVED' ? 'bg-credit-soft text-credit' : 'bg-caution-soft text-caution'
                    }`}
                  >
                    {humanizeCode(t.status)}
                  </span>
                </div>
                <GrievanceThread
                  ticketId={String(t.id)}
                  status={t.status}
                  resolutionSummary={t.resolution_summary}
                  mode="customer"
                  onReopened={fetchTicketsRequest}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="gro" className="rounded-xl border border-rule dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-2">
        <h2 id="gro" className="text-lg font-semibold text-ink dark:text-white">{tp('Grievance Redressal Officer')}</h2>
        <p className="text-sm text-ink-soft dark:text-slate-300 flex items-center gap-1.5">
          <Clock className="w-4 h-4 text-ink-muted" aria-hidden="true" />
          {tp('Every complaint is resolved within 30 days. Raise it on this page.')}
        </p>
        <RulesDisclosure title={tp('Complaint rules and escalation')}>
          <p>
            You have the right to a fair, time-bound resolution of complaints (RBI NBFC-P2P Directions, paragraphs 51–53). The
            officer&apos;s name and a dedicated helpline will be published when Bankscart receives its Certificate of Registration;
            the appointment is pending until then.
          </p>
          <ul>
            <li className="flex items-start gap-1.5"><Mail className="mt-0.5 w-4 h-4 shrink-0" aria-hidden="true" />{tp('Email: not yet published. Please raise a request on this page.')}</li>
            <li className="flex items-start gap-1.5"><Phone className="mt-0.5 w-4 h-4 shrink-0" aria-hidden="true" />{tp("Phone: not yet allocated (sandbox).")}</li>
            <li className="flex items-start gap-1.5"><ShieldCheck className="mt-0.5 w-4 h-4 shrink-0" aria-hidden="true" />{tp("If unresolved: RBI Integrated Ombudsman Scheme (RB-IOS 2021), once our registration is granted and notified (paragraph 53).")}</li>
          </ul>
          <h3>{tp('Regulatory status')}</h3>
          <ul>
            <li>{tp('Grievance Redressal Officer: Pending Board Appointment upon CoR Grant')}</li>
            <li>{tp("Resolution deadline: Max 30 Days (RBI Para 51). We aim to acknowledge within 48 hours (internal target, not yet board-approved).")}</li>
            <li>{tp("Ombudsman Scheme (RB-IOS): Contingent on CoR Grant & RBI Notification (Para 53)")}</li>
          </ul>
        </RulesDisclosure>
      </section>

      <section aria-labelledby="faq" className="space-y-3">
        <h2 id="faq" className="text-lg font-semibold text-ink dark:text-white">{tp('Common questions')}</h2>
        <div className="space-y-2">
          {FAQS.map((faq, idx) => {
            const isOpen = openFaq === idx;
            return (
              <div key={idx} className="border border-rule dark:border-slate-800 rounded-lg overflow-hidden bg-white dark:bg-[#111827]">
                <button
                  type="button"
                  onClick={() => setOpenFaq(isOpen ? null : idx)}
                  aria-expanded={isOpen}
                  className="w-full p-4 text-left text-sm font-medium text-ink dark:text-white flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                >
                  <span>{faq.q}</span>
                  {isOpen ? <ChevronUp className="w-4 h-4 text-ink-muted shrink-0" aria-hidden="true" /> : <ChevronDown className="w-4 h-4 text-ink-muted shrink-0" aria-hidden="true" />}
                </button>
                {isOpen && <div className="px-4 pb-4 text-sm text-ink-soft dark:text-slate-400 leading-relaxed">{faq.a}</div>}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
