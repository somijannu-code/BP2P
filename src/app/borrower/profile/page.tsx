'use client';
import { apiError } from '@/lib/client/api-error';
import { useI18n } from '@/lib/i18n/client';
import { SelectField } from '@/components/ui/SelectField';

// =============================================================================
// Bankscart Borrower Profile & Settings Editor
// Phase 19: Complete Borrower Portal Modernization
// =============================================================================

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  BorrowerPageHeader,
  FormSection,
  KycStatusIndicator,
  ErrorState,
} from '@/components/borrower/BorrowerComponents';
import {
  User,
  ShieldCheck,
  CreditCard,
  MapPin,
  Briefcase,
  Save,
  CheckCircle2,
  Lock,
  Building,
  RefreshCw,
} from 'lucide-react';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { csrfHeaders } from '@/lib/client/csrf-headers';

interface BorrowerProfileData {
  participantId?: string;
  authUserId?: number;
  legalName?: string;
  email?: string;
  phone?: string;
  panMasked?: string;
  aadhaarLast4?: string;
  kycStatus?: string;
  bankAccount?: {
    accountNumber?: string;
    ifscCode?: string;
    bankName?: string;
    accountHolderName?: string;
  };
  residentialAddress?: {
    addressLine?: string;
    city?: string;
    state?: string;
    pincode?: string;
  };
  employment?: {
    type?: string;
    employerName?: string;
    monthlyIncome?: number | string;
    workExperienceYears?: number;
  };
}

export default function BorrowerProfilePage() {
  const { tp } = useI18n();
  const [profile, setProfile] = useState<BorrowerProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Form State
  const [formData, setFormData] = useState({
    legalName: '',
    phone: '',
    addressLine: '',
    city: '',
    state: '',
    pincode: '',
    accountNumber: '',
    ifscCode: '',
    bankName: '',
    employmentType: '',
    residentialStatus: '',
    employerName: '',
    monthlyIncome: '',
    experienceYears: '',
  });

  const fetchProfileRequest = () => {
    return Promise.resolve()
      .then(async () => {
      const res = await fetch('/api/v1/borrower/profile', { credentials: 'same-origin' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw apiError(data, 'Failed to fetch profile.');
      }
      setProfile(data.profile);
      setFormData({
        legalName: data.profile.fullName || data.profile.legalName || '',
        phone: data.profile.phone || '',
        addressLine: data.profile.residentialAddress?.addressLine || '',
        city: data.profile.residentialAddress?.city || '',
        state: data.profile.residentialAddress?.state || '',
        pincode: data.profile.residentialAddress?.pincode || '',
        accountNumber: data.profile.bankAccount?.accountNumber || '',
        ifscCode: data.profile.bankAccount?.ifscCode || '',
        bankName: data.profile.bankAccount?.bankName || '',
        // Phase 71: show only what is on file; never assume an employment type.
        employmentType: data.profile.employment?.employmentType || '',
        residentialStatus: data.profile.employment?.residentialStatus || '',
        employerName: data.profile.employment?.employerName || '',
        monthlyIncome: Number(data.profile.employment?.monthlyIncomePaise || 0) > 0 ? String(Number(data.profile.employment.monthlyIncomePaise) / 100) : '',
        experienceYears: data.profile.employment?.workExperienceYears ? String(data.profile.employment.workExperienceYears) : '',
      });
    })
      .catch((err: any) => {
      setError(friendlyErrorMessage(err));
    })
      .finally(() => {
      setLoading(false);
    });
  };
  const fetchProfile = () => {
    setLoading(true);
    setError(null);
    return fetchProfileRequest();
  };

  useEffect(() => {
    fetchProfileRequest();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccessMessage(null);

    try {
      const res = await fetch('/api/v1/borrower/profile', {
        method: 'PUT',
        headers: { ...csrfHeaders(), 'Content-Type': 'application/json' },
        // The fields the profile API saves (it ignores anything else).
        body: JSON.stringify({
          phone: formData.phone,
          employmentType: formData.employmentType || undefined,
          residentialStatus: formData.residentialStatus || undefined,
          employerName: formData.employerName,
          monthlyIncomePaise: formData.monthlyIncome ? Math.round(parseFloat(formData.monthlyIncome) * 100) : undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw apiError(data, 'Failed to update profile.');
      }

      setSuccessMessage('Profile saved.');
      setTimeout(() => setSuccessMessage(null), 4000);
      await fetchProfile();
    } catch (err: any) {
      setError(friendlyErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="p-16 text-center text-slate-500 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl">
        <RefreshCw className="w-8 h-8 animate-spin mx-auto text-[var(--bkc-primary)] mb-2" />
        <p className="text-xs font-semibold">{tp('Loading profile details...')}</p>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <BorrowerPageHeader
        title={tp('Profile')}
        description={tp('Your personal and work details.')}
        badge={<KycStatusIndicator status={profile?.kycStatus || 'PENDING'} />}
      />

      {successMessage && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-lg text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          <span>{successMessage}</span>
        </div>
      )}

      {error && <ErrorState title={tp('We couldn\'t save your profile')} message={error} />}

      {/* Identity Protection Notice */}
      <div className="p-4 bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-xl flex items-center justify-between text-xs">
        <div className="flex items-center gap-3">
          <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0" />
          <div>
            <span className="font-bold text-slate-900 dark:text-white block">
              {tp('Your ID numbers are hidden')}
            </span>
            <span className="text-slate-500 text-xs">
              {tp('PAN')} {profile?.panMasked || '—'} {tp('· Aadhaar')} {profile?.aadhaarLast4 ? `XXXX XXXX ${profile.aadhaarLast4}` : '—'}{tp('. Stored securely and shown masked.')}
            </span>
          </div>
        </div>
        <Link
          href="/borrower/kyc"
          className="px-3 py-1.5 rounded-lg bg-[var(--bkc-primary)] hover:bg-[var(--bkc-primary-hover)] text-white font-semibold text-xs transition-colors shrink-0"
        >
          {tp("View KYC Center")}
        </Link>
      </div>

      <form onSubmit={handleSave} className="space-y-6">
        {/* Personal Details */}
        <FormSection
          title={tp('Personal details')}
          description={tp('Your name comes from your verified PAN and Aadhaar.')}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="bp-legal-name" className="text-xs font-semibold text-[var(--bkc-ink)] block mb-1.5">
                {tp('Full Legal Name')}
              </label>
              <input
                id="bp-legal-name"
                type="text"
                value={formData.legalName}
                readOnly
                aria-describedby="legal-name-help"
                className="w-full min-h-[42px] px-3.5 py-2 text-sm rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface-alt)] text-[var(--bkc-muted)] cursor-not-allowed"
              />
              <p id="legal-name-help" className="mt-1 text-xs text-[var(--bkc-muted)]">
                {tp('Taken from your verified PAN and Aadhaar. To correct it, raise a request in Support.')}
              </p>
            </div>

            <div>
              <label htmlFor="bp-phone" className="text-xs font-semibold text-[var(--bkc-ink)] block mb-1.5">
                {tp('Contact Phone Number')}
              </label>
              <input
                id="bp-phone"
                type="tel"
                value={formData.phone}
                onChange={(e) => setFormData((p) => ({ ...p, phone: e.target.value }))}
                className="w-full min-h-[42px] px-3.5 py-2 text-sm rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] text-[var(--bkc-ink)] shadow-[0_1px_2px_rgba(11,31,58,0.04)]"
              />
            </div>
          </div>
        </FormSection>

        {/* Address and bank account are not edited here: the address comes from the identity check and a
            new bank account must be verified before use. */}
        <FormSection title={tp('Address and bank account')} description={tp('Taken from your identity check and bank verification.')}>
          <p className="text-sm text-ink-soft dark:text-slate-300">
            {tp('To change your address or the bank account your loan is paid into, raise a request in')}{' '}
            <Link href="/borrower/support" className="font-semibold text-brand-700 underline">{tp('Help and complaints')}</Link>{tp('. We verify the new details before using them.')}
          </p>
        </FormSection>

        {/* Employment & Income */}
        <FormSection
          title={tp('Work and income')}
          description={tp('Used to estimate what you can afford, and shown to lenders reviewing your request.')}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="bp-employment-type" className="text-xs font-semibold text-[var(--bkc-ink)] block mb-1.5">
                {tp('Employment Type')}
              </label>
              <SelectField
                id="bp-employment-type"
                value={formData.employmentType}
                onChange={(e) => setFormData((p) => ({ ...p, employmentType: e.target.value }))}
              >
                <option value="">{tp('— Not given —')}</option>
                <option value="SALARIED">{tp('Salaried')}</option>
                <option value="SELF_EMPLOYED_PROFESSIONAL">{tp('Self-Employed Professional')}</option>
                <option value="BUSINESS_OWNER">{tp('Business Owner / Partner')}</option>
              </SelectField>
            </div>

            <div>
              <label htmlFor="bp-residential-status" className="text-xs font-semibold text-[var(--bkc-ink)] block mb-1.5">
                {tp('Your home')}
              </label>
              <SelectField
                id="bp-residential-status"
                value={formData.residentialStatus}
                onChange={(e) => setFormData((p) => ({ ...p, residentialStatus: e.target.value }))}
              >
                <option value="">{tp('— Not given —')}</option>
                <option value="OWNED">{tp('I own it')}</option>
                <option value="RENTED">{tp('I rent it')}</option>
                <option value="PARENTAL">{tp('I live with family')}</option>
              </SelectField>
            </div>

            <div>
              <label htmlFor="bp-employer-name" className="text-xs font-semibold text-[var(--bkc-ink)] block mb-1.5">
                {tp('Employer / Business Name')}
              </label>
              <input
                id="bp-employer-name"
                type="text"
                value={formData.employerName}
                onChange={(e) => setFormData((p) => ({ ...p, employerName: e.target.value }))}
                className="w-full min-h-[42px] px-3.5 py-2 text-sm rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] text-[var(--bkc-ink)] shadow-[0_1px_2px_rgba(11,31,58,0.04)]"
              />
            </div>

            <div>
              <label htmlFor="bp-monthly-income" className="text-xs font-semibold text-[var(--bkc-ink)] block mb-1.5">
                {tp("Net Monthly In-Hand (₹)")}
              </label>
              <input
                id="bp-monthly-income"
                type="number"
                value={formData.monthlyIncome}
                onChange={(e) => setFormData((p) => ({ ...p, monthlyIncome: e.target.value }))}
                className="w-full min-h-[42px] px-3.5 py-2 text-sm rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] text-[var(--bkc-ink)] shadow-[0_1px_2px_rgba(11,31,58,0.04)]"
              />
            </div>

          </div>
        </FormSection>

        {/* Submit Button */}
        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-6 py-2.5 rounded-lg text-xs font-semibold bg-[var(--bkc-primary)] hover:bg-[var(--bkc-primary-hover)] text-white shadow-xs transition-colors"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving Changes...' : 'Save changes'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
