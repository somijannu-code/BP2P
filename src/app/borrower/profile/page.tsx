'use client';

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

interface BorrowerProfileData {
  participantId?: string;
  authUserId?: number;
  legalName?: string;
  email?: string;
  phone?: string;
  maskedPan?: string;
  maskedAadhaar?: string;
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
    employmentType: 'SALARIED',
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
        throw new Error(data.error || 'Failed to fetch profile.');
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
        employmentType: data.profile.employment?.type || 'SALARIED',
        employerName: data.profile.employment?.employerName || '',
        monthlyIncome: data.profile.employment?.monthlyIncome ? String(data.profile.employment.monthlyIncome) : '',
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
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          legalName: formData.legalName,
          phone: formData.phone,
          residentialAddress: {
            addressLine: formData.addressLine,
            city: formData.city,
            state: formData.state,
            pincode: formData.pincode,
          },
          bankAccount: {
            accountNumber: formData.accountNumber,
            ifscCode: formData.ifscCode,
            bankName: formData.bankName,
            accountHolderName: formData.legalName,
          },
          employment: {
            type: formData.employmentType,
            employerName: formData.employerName,
            monthlyIncome: parseFloat(formData.monthlyIncome) || 0,
            workExperienceYears: parseInt(formData.experienceYears, 10) || 0,
          },
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to update profile.');
      }

      setSuccessMessage('Profile and banking coordinates successfully updated.');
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
        <RefreshCw className="w-8 h-8 animate-spin mx-auto text-blue-600 mb-2" />
        <p className="text-xs font-semibold">Loading profile details...</p>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <BorrowerPageHeader
        title="Borrower Profile & Identity"
        description="Manage your institutional personal details, verified residential address, and settlement bank coordinates."
        breadcrumbs={[{ label: 'Profile' }]}
        badge={<KycStatusIndicator status={profile?.kycStatus || 'PENDING'} />}
      />

      {successMessage && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-lg text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          <span>{successMessage}</span>
        </div>
      )}

      {error && <ErrorState title="Profile Error" message={error} />}

      {/* Identity Protection Notice */}
      <div className="p-4 bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-xl flex items-center justify-between text-xs">
        <div className="flex items-center gap-3">
          <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0" />
          <div>
            <span className="font-bold text-slate-900 dark:text-white block">
              Identity Masking & Data Protection Active
            </span>
            <span className="text-slate-500 text-[11px]">
              PAN ({profile?.maskedPan || 'XXXXX0000X'}) and Aadhaar ({profile?.maskedAadhaar || 'XXXX-XXXX-0000'}) are securely tokenized per RBI confidentiality norms.
            </span>
          </div>
        </div>
        <Link
          href="/borrower/kyc"
          className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs transition-colors shrink-0"
        >
          View KYC Center
        </Link>
      </div>

      <form onSubmit={handleSave} className="space-y-6">
        {/* Personal Details */}
        <FormSection
          title="Personal Information"
          description="Your legal name as registered in the national tax and identity databases."
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                Full Legal Name
              </label>
              <input
                type="text"
                value={formData.legalName}
                readOnly
                aria-describedby="legal-name-help"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white cursor-not-allowed"
              />
              <p id="legal-name-help" className="mt-1 text-xs text-slate-500">
                Taken from your verified PAN and Aadhaar. To correct it, raise a request in Support.
              </p>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                Contact Phone Number
              </label>
              <input
                type="text"
                value={formData.phone}
                onChange={(e) => setFormData((p) => ({ ...p, phone: e.target.value }))}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
              />
            </div>
          </div>
        </FormSection>

        {/* Residential Address */}
        <FormSection
          title="Residential Address"
          description="Current primary residence used for geographic verification and credit scoring."
        >
          <div className="space-y-3">
            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                Address Line
              </label>
              <input
                type="text"
                placeholder="Apartment, Street Address"
                value={formData.addressLine}
                onChange={(e) => setFormData((p) => ({ ...p, addressLine: e.target.value }))}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">City</label>
                <input
                  type="text"
                  value={formData.city}
                  onChange={(e) => setFormData((p) => ({ ...p, city: e.target.value }))}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">State</label>
                <input
                  type="text"
                  value={formData.state}
                  onChange={(e) => setFormData((p) => ({ ...p, state: e.target.value }))}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">PIN Code</label>
                <input
                  type="text"
                  maxLength={6}
                  value={formData.pincode}
                  onChange={(e) => setFormData((p) => ({ ...p, pincode: e.target.value }))}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                />
              </div>
            </div>
          </div>
        </FormSection>

        {/* Bank Account Coordinates */}
        <FormSection
          title="Bank Settlement Coordinates"
          description="Designated bank account for loan disbursement and automated NACH / eNACH repayment deductions."
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                Account Number
              </label>
              <input
                type="text"
                placeholder="e.g. 5010023456789"
                value={formData.accountNumber}
                onChange={(e) => setFormData((p) => ({ ...p, accountNumber: e.target.value }))}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                IFSC Code
              </label>
              <input
                type="text"
                maxLength={11}
                placeholder="HDFC0001234"
                value={formData.ifscCode}
                onChange={(e) => setFormData((p) => ({ ...p, ifscCode: e.target.value.toUpperCase() }))}
                className="w-full px-3 py-2 text-xs font-mono uppercase rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                Bank Name
              </label>
              <input
                type="text"
                placeholder="HDFC Bank"
                value={formData.bankName}
                onChange={(e) => setFormData((p) => ({ ...p, bankName: e.target.value }))}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
              />
            </div>
          </div>
        </FormSection>

        {/* Employment & Income */}
        <FormSection
          title="Employment & Professional Background"
          description="Capacity indicators used for algorithmic eligibility pre-checks and manual lender assessment."
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                Employment Type
              </label>
              <select
                value={formData.employmentType}
                onChange={(e) => setFormData((p) => ({ ...p, employmentType: e.target.value }))}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
              >
                <option value="SALARIED">Salaried Employee</option>
                <option value="SELF_EMPLOYED">Self-Employed Professional</option>
                <option value="BUSINESS_OWNER">Business Owner / Partner</option>
              </select>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                Employer / Business Name
              </label>
              <input
                type="text"
                value={formData.employerName}
                onChange={(e) => setFormData((p) => ({ ...p, employerName: e.target.value }))}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                Net Monthly In-Hand (₹)
              </label>
              <input
                type="number"
                value={formData.monthlyIncome}
                onChange={(e) => setFormData((p) => ({ ...p, monthlyIncome: e.target.value }))}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                Total Experience (Years)
              </label>
              <input
                type="number"
                value={formData.experienceYears}
                onChange={(e) => setFormData((p) => ({ ...p, experienceYears: e.target.value }))}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
              />
            </div>
          </div>
        </FormSection>

        {/* Submit Button */}
        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-6 py-2.5 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white shadow-xs transition-colors"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving Changes...' : 'Save Profile Changes'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
