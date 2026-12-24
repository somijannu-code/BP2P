'use client';

import { errorTextInUiLang } from '@/lib/ui/friendly-error';
import { statusLabel } from '@/lib/ui/format';
import { useI18n, LegalPhrase } from '@/lib/i18n/client';
import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { CheckCircle2, AlertCircle, FileText } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input, Select } from '@/components/ui/Input';
import { csrfHeaders } from '@/lib/client/csrf-headers';
import { AgreeToTerms, TermsLink } from '@/components/ui/TermsConsent';

interface CustomerGrievanceModalProps {
  isOpen: boolean;
  onClose: () => void;
  participantId?: number;
  participantRole: string;
}

export function CustomerGrievanceModal({
  isOpen,
  onClose,
  participantRole,
}: CustomerGrievanceModalProps) {
  const { tp } = useI18n();
  const isPublic = participantRole === 'PUBLIC';
  const [activeTab, setActiveTab] = useState<'NEW' | 'HISTORY'>('NEW');
  const [category, setCategory] = useState<string>('DISPUTED_CHARGES');
  const [subject, setSubject] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [priority, setPriority] = useState<string>('NORMAL');
  const [declared, setDeclared] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [tickets, setTickets] = useState<any[]>([]);
  const [loadingTickets, setLoadingTickets] = useState<boolean>(false);
  const [successTicket, setSuccessTicket] = useState<any | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fetchTicketsRequest = () => {
    return Promise.resolve()
      .then(async () => {
      const res = await fetch('/api/v1/compliance/grievances', {
        credentials: 'same-origin',
      });
      const data = await res.json();
      if (data.success) {
        setTickets(data.tickets || []);
      }
    })
      .catch(() => {
      // Fallback
    })
      .finally(() => {
      setLoadingTickets(false);
    });
  };
  const fetchTickets = () => {
    setLoadingTickets(true);
    return fetchTicketsRequest();
  };

  useEffect(() => {
    if (isOpen && !isPublic) {
      fetchTicketsRequest();
    }
  }, [isOpen, isPublic]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPublic) {
      setErrorMsg(tp('Please sign in to submit a complaint.'));
      return;
    }
    if (!subject.trim() || !description.trim()) {
      setErrorMsg('Please provide both subject and detailed description.');
      return;
    }
    if (!declared) {
      setErrorMsg('Please confirm that the submitted information is true and accurate.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/v1/compliance/grievances', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...csrfHeaders(),
        },
        body: JSON.stringify({
          action: 'SUBMIT',
          category,
          subject,
          description,
          priority,
        }),
      });

      const data = await res.json();
      if (data.success) {
        setSuccessTicket(data.ticket);
        setSubject('');
        setDescription('');
        setDeclared(false);
        fetchTickets();
      } else {
        setErrorMsg(data.error || 'Failed to submit grievance');
      }
    } catch (err: any) {
      setErrorMsg(errorTextInUiLang(err, 'Error connecting to grievance portal'));
    } finally {
      setSubmitting(false);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'RESOLVED':
        return <Badge variant="success" size="sm" dot>{tp("Resolved")}</Badge>;
      case 'IN_INVESTIGATION':
      case 'ACKNOWLEDGED':
        return <Badge variant="info" size="sm" dot>{tp("In Review")}</Badge>;
      case 'ESCALATED_OMBUDSMAN':
        return <Badge variant="danger" size="sm" dot>{tp("Escalated to Ombudsman")}</Badge>;
      default:
        return <Badge variant="warning" size="sm" dot>{tp("Submitted")}</Badge>;
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={tp("Customer Support & Grievance Redressal Portal")}
      maxWidth="xl"
    >
      <div className="space-y-5">
        <div className="text-sm text-slate-600 dark:text-slate-300">
          We reply within 48 hours and resolve every complaint within 30 days.{' '}
          <TermsLink label={tp("How complaints are handled")} title={tp("How complaints are handled")}>
            <p>{tp("We aim to acknowledge every complaint within 48 hours. This is our own service target, not a legal deadline.")}</p>
            <p>{tp("The Grievance Redressal Officer resolves every complaint within one month (30 calendar days), as required by paragraph 51 of the RBI NBFC-P2P Directions, 2025. Escalation details are published under paragraph 52.")}</p>
            <p>{tp("If an eligible complaint is not resolved within one month, you may take it to the Reserve Bank – Integrated Ombudsman Scheme (RB-IOS), subject to its eligibility rules (paragraph 53).")}</p>
          </TermsLink>
        </div>

        {isPublic ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-6 text-center space-y-4">
            <h4 className="font-bold text-sm text-slate-900 dark:text-white">
              {tp('Sign in to raise or track a complaint')}
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-300 max-w-md mx-auto leading-relaxed">
              {tp('Complaints are linked to your verified account so our Grievance Redressal Officer can reply securely and track the 30-day resolution limit.')}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <Link
                href="/login"
                onClick={onClose}
                className="inline-flex items-center justify-center px-4 py-2 rounded-lg text-xs font-semibold bg-brand-600 text-white hover:bg-brand-700 transition-colors"
              >
                {tp('Sign in to continue')}
              </Link>
              <Link
                href="/help"
                onClick={onClose}
                className="inline-flex items-center justify-center px-4 py-2 rounded-lg text-xs font-semibold border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 transition-colors"
              >
                {tp('Visit help centre')}
              </Link>
            </div>
            <div className="pt-1">
              <Button variant="ghost" size="sm" type="button" onClick={onClose}>
                {tp('Close')}
              </Button>
            </div>
          </div>
        ) : (
        <>
        {/* Tab Switcher */}
        <div className="flex border-b border-slate-200 dark:border-slate-800 text-xs">
          <button
            type="button"
            onClick={() => { setActiveTab('NEW'); setSuccessTicket(null); setErrorMsg(null); }}
            className={`pb-2.5 px-4 font-semibold border-b-2 transition-colors ${
              activeTab === 'NEW'
                ? 'border-brand-600 text-brand-600 dark:text-brand-400'
                : 'border-transparent text-slate-500 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            {tp("Submit New Complaint")}
          </button>
          <button
            type="button"
            onClick={() => { setActiveTab('HISTORY'); fetchTickets(); }}
            className={`pb-2.5 px-4 font-semibold border-b-2 transition-colors flex items-center gap-1.5 ${
              activeTab === 'HISTORY'
                ? 'border-brand-600 text-brand-600 dark:text-brand-400'
                : 'border-transparent text-slate-500 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <span>{tp("My Submitted Tickets")}</span>
            {tickets.length > 0 && (
              <span className="text-xs px-1.5 py-0.2 rounded-full font-mono bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300">
                {tickets.length}
              </span>
            )}
          </button>
        </div>

        {/* Tab 1: Submit Form */}
        {activeTab === 'NEW' && (
          <div>
            {successTicket ? (
              <div className="p-6 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-center space-y-3">
                <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
                <h4 className="font-bold text-sm text-emerald-900 dark:text-emerald-100">
                  {tp("Grievance Ticket Registered Successfully")}
                </h4>
                <div className="p-3 bg-white dark:bg-slate-900 rounded-lg inline-block font-mono text-sm font-bold border border-emerald-200 dark:border-emerald-700">
                  Ref Number: {successTicket.ticketNumber || successTicket.ticket_number}
                </div>
                <p className="text-xs text-emerald-800 dark:text-emerald-200 max-w-md mx-auto">
                  {tp("Your complaint has been assigned to our Grievance Redressal Officer. You can track updates in the \"My Submitted Tickets\" tab.")}
                </p>
                <div className="pt-2">
                  <Button variant="outline" size="sm" onClick={() => setSuccessTicket(null)}>
                    {tp("Submit Another Inquiry")}
                  </Button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4 text-xs">
                {errorMsg && (
                  <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Select
                    label={tp("Complaint Category")}
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                  >
                    <option value="REPAYMENT_ALLOCATION">{tp("Disputed Charges / Escrow 2 Repayment Allocation")}</option>
                    <option value="KYC_VERIFICATION">{tp("KYC & Onboarding Verification")}</option>
                    <option value="ESCROW_DISBURSEMENT">{tp("Trustee Escrow 1 Funding & Disbursement")}</option>
                    <option value="COLLECTIONS_CONDUCT">{tp("Collection or recovery conduct")}</option>
                    <option value="DATA_PRIVACY_DPDP">{tp("Data Privacy, Correction & Retention Inquiry")}</option>
                    <option value="FRAUD_UNAUTHORIZED">{tp("Unauthorized Access / Security Concern")}</option>
                    <option value="OTHER">{tp("General Platform / Escrow Service Inquiry")}</option>
                  </Select>

                  <Select
                    label={tp("Urgency / Severity")}
                    value={priority}
                    onChange={(e) => setPriority(e.target.value)}
                  >
                    <option value="NORMAL">{tp("Normal (Standard 30-Day Resolution SLA)")}</option>
                    <option value="HIGH">{tp("High (Urgent Escalation)")}</option>
                    <option value="URGENT">{tp("Critical / Immediate Redressal")}</option>
                  </Select>
                </div>

                {category === 'DATA_PRIVACY_DPDP' && (
                  <div className="text-xs text-slate-600 dark:text-slate-400">
                    Some records must be kept by law even after a deletion request.{' '}
                    <TermsLink label={tp("Data privacy and retention")} title={tp("Data privacy and retention")}>
                      <p>{tp("You may send us requests about your personal data.")}</p>
                      <p>{tp("Under the Central Government's commencement schedule for the DPDP Act, 2023 (as of 17 November 2026), Sections 6(9) and 27(1)(d) commenced on 13 November 2026. Most Data Principal provisions (Sections 3–17, including statutory erasure rights) are scheduled to commence on 13 May 2027.")}</p>
                      <p>{tp("Deletion requests are assessed against legal retention periods:")}</p>
                      <ul>
                        <li>{tp("PMLA §12(1)(a) transaction records: 5 years from the transaction date.")}</li>
                        <li>{tp("PMLA §12(1)(c) and RBI KYC identity records: 5 years after the business relationship ends.")}</li>
                        <li>{tp("Companies Act §128 financial books: 8 years.")}</li>
                      </ul>
                      <p>{tp("Data with no legal retention requirement (for example marketing preferences or expired tokens) may be deleted once its purpose ends.")}</p>
                    </TermsLink>
                  </div>
                )}

                {category === 'COLLECTIONS_CONDUCT' && (
                  <div className="text-xs text-slate-600 dark:text-slate-400">
                    Harassment, coercion and calls outside 8 am – 7 pm are not allowed.{' '}
                    <TermsLink label={tp("Recovery code of conduct")} title={tp("Recovery code of conduct")}>
                      <p>{tp("Bankscart follows the recovery conduct rules in paragraph 47 of the RBI NBFC-P2P Directions, 2025 (separate from the wider Fair Practices Code duties in paragraphs 44–46).")}</p>
                      <p>{tp("Coercive tactics, harassment, uncivil conduct and contacting borrowers outside 08:00–19:00 IST are prohibited.")}</p>
                    </TermsLink>
                  </div>
                )}

                <Input
                  label={tp("Subject Summary")}
                  placeholder={tp("e.g., Clarification on late repayment penalty computation")}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  required
                />

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                    {tp("Detailed Factual Statement")}
                  </label>
                  <textarea
                    rows={4}
                    placeholder={tp("Provide specific dates, loan/application references, and facts...")}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    required
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500"
                  />
                </div>

                <AgreeToTerms
                  checked={declared}
                  onChange={setDeclared}
                  prefix="I confirm the facts above are accurate and agree to the"
                  linkLabel="complaint declaration"
                  title={tp("Complaint declaration")}
                >
                  <p><LegalPhrase text="I affirm that the facts stated in this complaint are accurate." /></p>
                  <p><LegalPhrase text="I request a formal review by the designated Grievance Redressal Officer under paragraphs 51–53 of the RBI NBFC-P2P Master Directions, 2025." /></p>
                </AgreeToTerms>

                <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <Button variant="ghost" size="sm" type="button" onClick={onClose}>
                    {tp("Cancel")}
                  </Button>
                  <Button variant="brand" size="sm" type="submit" isLoading={submitting}>
                    {tp("Submit Formal Grievance")}
                  </Button>
                </div>
              </form>
            )}
          </div>
        )}

        {/* Tab 2: Ticket History */}
        {activeTab === 'HISTORY' && (
          <div className="space-y-3">
            {loadingTickets ? (
              <div className="py-8 text-center text-slate-400">{tp("Loading your tickets...")}</div>
            ) : tickets.length === 0 ? (
              <div className="py-8 text-center text-slate-500">
                <FileText className="w-8 h-8 mx-auto text-slate-400 mb-2 stroke-[1.5]" />
                <p className="font-semibold text-xs">{tp("No grievance tickets recorded")}</p>
                <p className="text-xs text-slate-400">{tp("Any complaints you submit will appear here with live resolution status.")}</p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 border rounded-xl overflow-hidden">
                {tickets.map((t) => (
                  <div key={t.id} className="p-3.5 space-y-2 bg-white dark:bg-slate-900">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-xs text-slate-900 dark:text-slate-100">
                          {t.ticket_number || t.ticketNumber}
                        </span>
                        <Badge variant="neutral" size="sm">
                          {statusLabel(t.category)}
                        </Badge>
                      </div>
                      {getStatusBadge(t.status)}
                    </div>

                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      {t.subject}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      {t.description}
                    </p>

                    {t.resolution_summary && (
                      <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200">
                        <strong className="block font-semibold mb-0.5">{tp("Formal Officer Resolution:")}</strong>
                        <span>{t.resolution_summary}</span>
                      </div>
                    )}

                    <div className="flex items-center justify-between text-xs text-slate-400 pt-1">
                      <span>Submitted: {new Date(t.created_at).toLocaleDateString('en-IN', { month: 'short', day: 'numeric', year: 'numeric' })}</span>
                      <span>{tp("Resolved within 30 days")}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        </>
        )}
      </div>
    </Modal>
  );
}
