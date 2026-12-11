'use client';

// =============================================================================
// Bankscart borrower help and complaints — Route: /borrower/support
// Phase 19; Phase 66: the request form comes first; every grievance-redressal detail required by the
// RBI NBFC-P2P Directions (paras 51–53) and the Fair Practices Code is kept, in a tidy block below.
// =============================================================================

import { RulesDisclosure } from '@/components/ui/RulesDisclosure';
import React, { useState, useEffect } from 'react';
import {
  BorrowerPageHeader,
  FormSection,
  ErrorState,
} from '@/components/borrower/BorrowerComponents';
import { ShieldCheck, Send, Clock, CheckCircle2, Mail, Phone, ChevronDown, ChevronUp } from 'lucide-react';
import { humanizeCode } from '@/lib/ui/format';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { csrfHeaders } from '@/lib/client/csrf-headers';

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
        throw new Error(data.error || 'Failed to submit grievance ticket.');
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
      a: 'Yes. As RBI rules require, your account status and repayment history are reported to the four credit bureaus (TransUnion CIBIL, Equifax, Experian and CRIF High Mark). Paying on time helps your credit score.',
    },
    {
      q: 'What if my complaint is not resolved?',
      a: 'We must resolve complaints within 30 days (RBI NBFC-P2P Directions, 2025, paragraph 51). We aim to acknowledge them within 48 hours; this is an internal target, not yet board-approved. If your complaint is still unresolved after 30 days, you can escalate it to the Reserve Bank – Integrated Ombudsman Scheme, 2021 at https://cms.rbi.org.in. That route applies once Bankscart receives its Certificate of Registration (paragraph 53).',
    },
  ];

  const field = 'w-full px-3 py-2 text-sm rounded-lg border border-rule dark:border-slate-700 bg-white dark:bg-slate-900 text-ink dark:text-white';
  const label = 'text-sm font-medium text-ink dark:text-slate-300 block mb-1';

  return (
    <div className="max-w-3xl space-y-6">
      <BorrowerPageHeader
        title="Help and complaints"
        description="Ask a question or raise a complaint. Every request gets a reference number so you can follow it."
        breadcrumbs={[{ label: 'Help and complaints' }]}
      />

      {successMessage && (
        <div role="status" className="p-3 bg-credit-soft border border-credit/20 rounded-lg text-sm text-credit flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
          <span>{successMessage}</span>
        </div>
      )}

      {error && <ErrorState title="We couldn't send your request" message={error} />}

      <FormSection title="Raise a request" description="Tell us what happened. Include a loan or payment reference if you have one.">
        <form onSubmit={handleSubmitTicket} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="ticket-category" className={label}>What is it about?</label>
              <select id="ticket-category" value={category} onChange={(e) => setCategory(e.target.value)} className={field}>
                <option value="REPAYMENT_ISSUE">EMIs and repayments</option>
                <option value="LOAN_APPLICATION">My loan application</option>
                <option value="DISBURSEMENT">Loan payout</option>
                <option value="KYC_VERIFICATION">Identity check and documents</option>
                <option value="CREDIT_BUREAU">Credit bureau reporting</option>
                <option value="TECHNICAL_SUPPORT">Signing in or using the site</option>
                <option value="OTHER">Something else</option>
              </select>
            </div>

            <div>
              <label htmlFor="ticket-priority" className={label}>How urgent is it?</label>
              <select id="ticket-priority" value={priority} onChange={(e) => setPriority(e.target.value)} className={field}>
                <option value="NORMAL">Normal</option>
                <option value="URGENT">Urgent (overdue EMI or payout blocked)</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="ticket-subject" className={label}>Subject</label>
            <input
              id="ticket-subject"
              type="text"
              required
              placeholder="For example: EMI taken twice this month"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className={field}
            />
          </div>

          <div>
            <label htmlFor="ticket-description" className={label}>What happened?</label>
            <textarea
              id="ticket-description"
              rows={4}
              required
              placeholder="Describe the problem and add any loan or transaction reference."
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
        <h2 id="my-requests" className="text-lg font-semibold text-ink dark:text-white">Your requests</h2>
        {loading ? (
          <p className="text-sm text-ink-muted">Loading…</p>
        ) : tickets.length === 0 ? (
          <p className="text-sm text-ink-muted">You haven&apos;t raised any requests.</p>
        ) : (
          <ul className="divide-y divide-rule dark:divide-slate-800 rounded-xl border border-rule dark:border-slate-800 bg-white dark:bg-[#111827]">
            {tickets.map((t) => (
              <li key={t.id} className="p-4 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-ink dark:text-white truncate">{t.subject}</p>
                  <p className="text-xs text-ink-muted">
                    Ref. {t.ticket_number || `TICK-${t.id}`} · {humanizeCode(t.category)} · Raised{' '}
                    {new Date(t.created_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                  </p>
                </div>
                <span
                  className={`shrink-0 text-xs font-medium px-2 py-0.5 rounded-full ${
                    t.status === 'RESOLVED' ? 'bg-credit-soft text-credit' : 'bg-caution-soft text-caution'
                  }`}
                >
                  {humanizeCode(t.status)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="gro" className="rounded-xl border border-rule dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-3">
        <h2 id="gro" className="text-lg font-semibold text-ink dark:text-white">Grievance Redressal Officer</h2>
        <p className="text-sm text-ink-soft dark:text-slate-300">
          You have the right to a fair, time-bound resolution of complaints (RBI NBFC-P2P Directions, paragraphs 51–53). The
          officer&apos;s name and a dedicated helpline will be published when Bankscart receives its Certificate of Registration;
          the appointment is pending until then.
        </p>
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-sm">
          <div>
            <dt className="text-ink-muted flex items-center gap-1.5"><Mail className="w-4 h-4" aria-hidden="true" />Email</dt>
            <dd className="text-ink dark:text-white">Not yet published. Please raise a request on this page.</dd>
          </div>
          <div>
            <dt className="text-ink-muted flex items-center gap-1.5"><Phone className="w-4 h-4" aria-hidden="true" />Phone</dt>
            <dd className="text-ink dark:text-white">Not yet allocated (sandbox)</dd>
          </div>
          <div>
            <dt className="text-ink-muted flex items-center gap-1.5"><Clock className="w-4 h-4" aria-hidden="true" />Resolution time</dt>
            <dd className="text-ink dark:text-white">Within 30 days at most (paragraph 51). We aim to acknowledge within 48 hours (internal target, not yet board-approved).</dd>
          </div>
          <div>
            <dt className="text-ink-muted flex items-center gap-1.5"><ShieldCheck className="w-4 h-4" aria-hidden="true" />If unresolved</dt>
            <dd className="text-ink dark:text-white">RBI Integrated Ombudsman Scheme (RB-IOS 2021), once our registration is granted and notified (paragraph 53).</dd>
          </div>
        </dl>
        <RulesDisclosure title="Regulatory status">
          <ul className="list-disc pl-5 space-y-1">
            <li>Grievance Redressal Officer: Pending Board Appointment upon CoR Grant</li>
            <li>Resolution deadline: Max 30 Days (RBI Para 51)</li>
            <li>Ombudsman Scheme (RB-IOS): Contingent on CoR Grant & RBI Notification (Para 53)</li>
          </ul>
        </RulesDisclosure>
      </section>

      <section aria-labelledby="faq" className="space-y-3">
        <h2 id="faq" className="text-lg font-semibold text-ink dark:text-white">Common questions</h2>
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
