'use client';

import React, { useState, useEffect } from 'react';
import { ShieldAlert, CheckCircle2, Clock, HelpCircle, AlertCircle, FileText, X, Scale } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input, Select } from '@/components/ui/Input';
import { csrfHeaders } from '@/lib/client/csrf-headers';

interface CustomerGrievanceModalProps {
  isOpen: boolean;
  onClose: () => void;
  participantId?: number;
  participantRole: string;
}

export function CustomerGrievanceModal({
  isOpen,
  onClose,
  participantId = 101,
  participantRole,
}: CustomerGrievanceModalProps) {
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
    if (isOpen) {
      fetchTicketsRequest();
    }
  }, [isOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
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
      setErrorMsg(err.message || 'Error connecting to grievance portal');
    } finally {
      setSubmitting(false);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'RESOLVED':
        return <Badge variant="success" size="sm" dot>Resolved</Badge>;
      case 'IN_INVESTIGATION':
      case 'ACKNOWLEDGED':
        return <Badge variant="info" size="sm" dot>In Review</Badge>;
      case 'ESCALATED_OMBUDSMAN':
        return <Badge variant="danger" size="sm" dot>Escalated (RBI Ombudsman)</Badge>;
      default:
        return <Badge variant="warning" size="sm" dot>Submitted</Badge>;
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Customer Support & Grievance Redressal Portal"
      maxWidth="xl"
    >
      <div className="space-y-5">
        {/* Statutory Regulatory Header Notice */}
        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
          <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100 mb-1">
            <Scale className="w-4 h-4 text-brand-600 dark:text-brand-400" />
            <span>RBI Customer Grievance Redressal Framework (NBFC-P2P Directions 2025 Paragraphs 51–53)</span>
          </div>
          <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Complaints are acknowledged within our 48-hour internal service target (not a statutory deadline) and disposed by the Grievance Redressal Officer within the statutory maximum of one month (30 calendar days) under Paragraph 51. Escalation details are published under Paragraph 52, and eligible unresolved disputes beyond one month may be referred to the Reserve Bank – Integrated Ombudsman Scheme (RB-IOS) subject to applicability criteria under Paragraph 53.
          </p>
        </div>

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
            Submit New Complaint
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
            <span>My Submitted Tickets</span>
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
                  Grievance Ticket Registered Successfully
                </h4>
                <div className="p-3 bg-white dark:bg-slate-900 rounded-lg inline-block font-mono text-sm font-bold border border-emerald-200 dark:border-emerald-700">
                  Ref Number: {successTicket.ticketNumber || successTicket.ticket_number}
                </div>
                <p className="text-xs text-emerald-800 dark:text-emerald-200 max-w-md mx-auto">
                  Your complaint has been assigned to our Grievance Redressal Officer. You can track updates in the &quot;My Submitted Tickets&quot; tab.
                </p>
                <div className="pt-2">
                  <Button variant="outline" size="sm" onClick={() => setSuccessTicket(null)}>
                    Submit Another Inquiry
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
                    label="Complaint Category"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                  >
                    <option value="REPAYMENT_ALLOCATION">Disputed Charges / Escrow 2 Repayment Allocation</option>
                    <option value="KYC_VERIFICATION">KYC & Onboarding Verification</option>
                    <option value="ESCROW_DISBURSEMENT">Trustee Escrow 1 Funding & Disbursement</option>
                    <option value="COLLECTIONS_CONDUCT">Collection / Recovery Conduct (RBI Directions §47)</option>
                    <option value="DATA_PRIVACY_DPDP">Data Privacy, Correction & Retention Inquiry</option>
                    <option value="FRAUD_UNAUTHORIZED">Unauthorized Access / Security Concern</option>
                    <option value="OTHER">General Platform / Escrow Service Inquiry</option>
                  </Select>

                  <Select
                    label="Urgency / Severity"
                    value={priority}
                    onChange={(e) => setPriority(e.target.value)}
                  >
                    <option value="NORMAL">Normal (Standard 30-Day Resolution SLA)</option>
                    <option value="HIGH">High (Urgent Escalation)</option>
                    <option value="URGENT">Critical / Immediate Redressal</option>
                  </Select>
                </div>

                {category === 'DATA_PRIVACY_DPDP' && (
                  <div className="p-2.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800 text-xs text-indigo-900 dark:text-indigo-300 leading-relaxed">
                    <strong>Data Privacy & Statutory Retention Notice:</strong> You may submit requests regarding your personal data. Under the Central Government commencement schedule for the DPDP Act, 2023 (as of 17 November 2026), Sections 6(9) and 27(1)(d) commenced on 13 November 2026, while most substantive Data Principal provisions (Sections 3–17, including statutory erasure rights) are scheduled to commence on 13 May 2027. Data deletion requests are evaluated subject to differentiated statutory retention requirements: PMLA §12(1)(a) transaction records (5 years from transaction date), PMLA §12(1)(c) & RBI KYC identity records (5 years after end of business relationship), and Companies Act §128 financial books (8 years). Non-statutory data (e.g., marketing preferences or expired tokens) may be deleted once its purpose expires.
                  </div>
                )}

                {category === 'COLLECTIONS_CONDUCT' && (
                  <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-300 leading-relaxed">
                    <strong>Code of Conduct for Recovery Notice (RBI Directions 2025 Paragraph 47):</strong> Bankscart enforces strict compliance with Paragraph 47 recovery conduct rules (distinct from broader Fair Practices Code obligations under Paragraphs 44–46). Coercive tactics, harassment, uncivil conduct, and contacting borrowers outside permitted hours (08:00 to 19:00 IST) are strictly prohibited.
                  </div>
                )}

                <Input
                  label="Subject Summary"
                  placeholder="e.g., Clarification on late repayment penalty computation"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  required
                />

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                    Detailed Factual Statement
                  </label>
                  <textarea
                    rows={4}
                    placeholder="Provide specific dates, loan/application references, and facts..."
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    required
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500"
                  />
                </div>

                <label className="flex items-start gap-2.5 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={declared}
                    onChange={(e) => setDeclared(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                  />
                  <span className="text-xs text-slate-600 dark:text-slate-400 leading-normal">
                    I affirm that the facts stated above are accurate and request formal review by the designated Grievance Redressal Officer pursuant to Paragraphs 51–53 of RBI NBFC-P2P Master Directions, 2025.
                  </span>
                </label>

                <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <Button variant="ghost" size="sm" type="button" onClick={onClose}>
                    Cancel
                  </Button>
                  <Button variant="brand" size="sm" type="submit" isLoading={submitting}>
                    Submit Formal Grievance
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
              <div className="py-8 text-center text-slate-400">Loading your tickets...</div>
            ) : tickets.length === 0 ? (
              <div className="py-8 text-center text-slate-500">
                <FileText className="w-8 h-8 mx-auto text-slate-400 mb-2 stroke-[1.5]" />
                <p className="font-semibold text-xs">No grievance tickets recorded</p>
                <p className="text-xs text-slate-400">Any complaints you submit will appear here with live resolution status.</p>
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
                          {t.category}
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
                        <strong className="block font-semibold mb-0.5">Formal Officer Resolution:</strong>
                        <span>{t.resolution_summary}</span>
                      </div>
                    )}

                    <div className="flex items-center justify-between text-xs text-slate-400 pt-1">
                      <span>Submitted: {new Date(t.created_at).toLocaleDateString('en-IN', { month: 'short', day: 'numeric', year: 'numeric' })}</span>
                      <span>SLA: 30 Days (RBI Mandate)</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
