'use client';
import { apiError } from '@/lib/client/api-error';
import { useI18n } from '@/lib/i18n/client';

// =============================================================================
// Bankscart Lender Profile & Investor Governance
// Route: /lender/profile
// Phase 20: Complete Lender Portal Modernization
// Shows authenticated lender identity, nominee details, and exposure declarations
// =============================================================================

import React, { useState, useEffect } from 'react';
import {
  LenderPageHeader,
  KycStatusIndicator,
  LenderErrorState,
  getLenderCsrfHeaders,
} from '@/components/lender/LenderComponents';
import {
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  Save,
  Heart,
} from 'lucide-react';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { formatPersonName, humanizeCode } from '@/lib/ui/format';

export default function LenderProfilePage() {
  const { tp } = useI18n();
  const [loading, setLoading] = useState<boolean>(true);
  const [profile, setProfile] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<boolean>(false);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Form states
  const [phone, setPhone] = useState<string>('');
  const [nomineeName, setNomineeName] = useState<string>('');
  const [nomineeRelationship, setNomineeRelationship] = useState<string>('');
  const [nomineeContact, setNomineeContact] = useState<string>('');
  const [riskProfile, setRiskProfile] = useState<string>('MODERATE');
  const [outsideExposureRupees, setOutsideExposureRupees] = useState<string>('0');

  const fetchProfileRequest = () => {
    fetch('/api/v1/lender/profile', { credentials: 'same-origin' })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}: Failed to load profile.`);
        return res.json();
      })
      .then((data) => {
        if (!data.success) throw apiError(data, "Couldn't load profile. Please try again.");
        const p = data.profile;
        setProfile(p);
        setPhone(p.phone || '');
        setNomineeName(p.nominee?.name || '');
        setNomineeRelationship(p.nominee?.relationship || '');
        setNomineeContact(p.nominee?.contact || '');
        setRiskProfile(p.preferences?.riskToleranceProfile || 'MODERATE');
        setOutsideExposureRupees(
          (Number(p.preferences?.declaredOutsideP2pExposurePaise || 0) / 100).toString()
        );
      })
      .catch((err) => {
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

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveSuccess(null);
    setSaveError(null);

    try {
      const parsedRupees = parseFloat(outsideExposureRupees || '0');
      if (isNaN(parsedRupees) || parsedRupees < 0) {
        throw new Error('Declared outside P2P exposure must be zero or positive.');
      }

      const paise = Math.round(parsedRupees * 100);
      const res = await fetch('/api/v1/lender/profile', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...getLenderCsrfHeaders(),
        },
        credentials: 'same-origin',
        body: JSON.stringify({
          phone,
          nomineeName,
          nomineeRelationship,
          nomineeContact,
          riskToleranceProfile: riskProfile,
          declaredOutsideP2pExposurePaise: paise.toString(),
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw apiError(data, "Couldn't save your changes. Please try again.");
      }

      setSaveSuccess('Saved. Your nominee and details are up to date.');
      fetchProfile();
    } catch (err: any) {
      setSaveError(friendlyErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-16 bg-slate-200 dark:bg-slate-800 rounded-xl" />
        <div className="h-64 bg-slate-200 dark:bg-slate-800 rounded-xl" />
      </div>
    );
  }

  if (error || !profile) {
    return (
      <LenderErrorState
        title={tp('Couldn\'t load your profile')}
        message={error || 'Something went wrong. Please try again.'}
        onRetry={fetchProfile}
      />
    );
  }

  return (
    <div className="space-y-6">
      <LenderPageHeader
        title={tp('Profile')}
        description={tp('Your verified identity, your nominee, and any P2P lending you do on other platforms.')}
        badge={<KycStatusIndicator status={profile.kycStatus} />}
        breadcrumbs={[{ label: tp('Profile') }]}
      />


      {saveSuccess && (
        <div role="status" className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-sm text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{saveSuccess}</span>
        </div>
      )}

      {saveError && (
        <div role="alert" className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-sm text-rose-800 dark:text-rose-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{saveError}</span>
        </div>
      )}

      {/* Two Columns: Verified Read-Only vs Editable Preferences */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Left Column: Verified Identity & Bank Account (Read-Only) */}
        <div className="rounded-xl border border-rule dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
          <h2 className="text-base font-semibold text-ink dark:text-white flex items-center gap-2 pb-3 border-b border-rule dark:border-slate-800">
            <ShieldCheck className="w-4 h-4 text-brand-600" aria-hidden="true" />
            {tp('Verified details')}
          </h2>

          <p className="text-sm text-ink-muted">{tp("These come from your identity check and can't be edited here. To correct them, contact Help.")}</p>
          <div className="space-y-1 text-sm">
            <div className="flex justify-between py-2 border-b border-rule dark:border-slate-800">
              <span className="text-ink-muted">{tp('Legal name')}</span>
              <span className="font-semibold text-ink dark:text-slate-200">{formatPersonName(profile.fullName)}</span>
            </div>
            <div className="flex justify-between py-2 border-b border-rule dark:border-slate-800">
              <span className="text-ink-muted">{tp('Lender type')}</span>
              <span className="font-semibold text-ink dark:text-slate-200">
                {humanizeCode(profile.lenderType) || 'Individual lender'}
              </span>
            </div>
            <div className="flex justify-between py-2 border-b border-rule dark:border-slate-800">
              <span className="text-ink-muted">{tp('Email')}</span>
              <span className="text-ink-soft dark:text-slate-300">{profile.email}</span>
            </div>
            <div className="flex justify-between py-2 border-b border-rule dark:border-slate-800">
              <span className="text-ink-muted">{tp('PAN')}</span>
              <span className="font-semibold text-ink dark:text-white">
                {profile.panMasked || 'Not verified yet'}
              </span>
            </div>
            <div className="flex justify-between py-2 border-b border-rule dark:border-slate-800">
              <span className="text-ink-muted">{tp('Aadhaar')}</span>
              <span className="font-semibold text-ink dark:text-white">
                {profile.aadhaarLast4 ? `XXXX-XXXX-${profile.aadhaarLast4}` : tp('Not provided')}
              </span>
            </div>
            <div className="flex justify-between py-2 border-b border-rule dark:border-slate-800">
              <span className="text-ink-muted">{tp('Bank account')}</span>
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                {profile.bankAccount?.accountNumberMasked
                  ? [profile.bankAccount?.bankName || tp('Bank account'), profile.bankAccount.accountNumberMasked, profile.bankAccount?.ifscCode ? `IFSC ${profile.bankAccount.ifscCode}` : null].filter(Boolean).join(' · ')
                  : profile.bankAccount?.isVerified ? tp('Verified account on file') : tp('Not added yet')}
              </span>
            </div>
            <div className="flex justify-between py-2 border-b border-rule dark:border-slate-800">
              <span className="text-ink-muted">{tp('Bank account check')}</span>
              {profile.bankAccount?.isVerified ? (
                <span className="font-semibold text-credit">{tp("Verified (sandbox test)")}</span>
              ) : (
                <span className="font-semibold text-caution">{tp('Not checked yet')}</span>
              )}
            </div>
            <div className="flex justify-between py-2">
              <span className="text-ink-muted">{tp('Net-worth certificate')}</span>
              <span className="font-bold text-slate-800 dark:text-slate-200">
                {profile.caCertificate?.hasValidCertificate ? (
                  <span className="text-credit">{tp("Verified (limit ₹50 lakh)")}</span>
                ) : (
                  <span className="text-ink-muted">
                    {tp(humanizeCode(profile.caCertificate?.verificationStatus) || 'Not submitted')} {tp('(limit ₹10 lakh)')}
                  </span>
                )}
              </span>
            </div>
          </div>
        </div>

        {/* Right Column: Editable Nominee & Investor Preferences */}
        <div className="rounded-xl border border-rule dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <h2 className="text-base font-semibold text-ink dark:text-white flex items-center gap-2 pb-3 border-b border-rule dark:border-slate-800">
            <Heart className="w-4 h-4 text-rose-500" aria-hidden="true" />
            {tp('Nominee and your declarations')}
          </h2>

          <form onSubmit={handleSaveProfile} className="space-y-4 text-sm">
            <div>
              <label htmlFor="lp-phone" className="block text-sm font-medium text-ink-soft mb-1">{tp('Mobile number')}</label>
              <input
                id="lp-phone"
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-rule dark:border-slate-800 bg-white dark:bg-slate-800 text-ink dark:text-white"
              />
            </div>

            <div>
              <label htmlFor="lp-nominee" className="block text-sm font-medium text-ink-soft mb-1">{tp("Nominee's full name")}</label>
              <input
                id="lp-nominee"
                type="text"
                placeholder={tp('e.g. Priya Sharma')}
                value={nomineeName}
                onChange={(e) => setNomineeName(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-rule dark:border-slate-800 bg-white dark:bg-slate-800 text-ink dark:text-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="lp-rel" className="block text-sm font-medium text-ink-soft mb-1">{tp('Relationship')}</label>
                <select
                  id="lp-rel"
                  value={nomineeRelationship}
                  onChange={(e) => setNomineeRelationship(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-rule dark:border-slate-800 bg-white dark:bg-slate-800 text-ink dark:text-white"
                >
                  <option value="">{tp('Choose…')}</option>
                  <option value="SPOUSE">{tp('Spouse')}</option>
                  <option value="CHILD">{tp('Child')}</option>
                  <option value="PARENT">{tp('Parent')}</option>
                  <option value="SIBLING">{tp('Sibling')}</option>
                </select>
              </div>
              <div>
                <label htmlFor="lp-ncontact" className="block text-sm font-medium text-ink-soft mb-1">{tp("Nominee's phone")}</label>
                <input
                  id="lp-ncontact"
                  type="text"
                  placeholder="+91 98765 43210"
                  value={nomineeContact}
                  onChange={(e) => setNomineeContact(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-rule dark:border-slate-800 bg-white dark:bg-slate-800 text-ink dark:text-white"
                />
              </div>
            </div>

            <div>
              <label htmlFor="lp-outside" className="block text-sm font-medium text-ink-soft mb-1">
                P2P lending on other platforms (₹)
              </label>
              <input
                id="lp-outside"
                aria-describedby="lp-outside-help"
                type="number"
                min={0}
                value={outsideExposureRupees}
                onChange={(e) => setOutsideExposureRupees(e.target.value)}
                placeholder="0"
                className="w-full px-3 py-2 text-sm rounded-lg border border-rule dark:border-slate-800 bg-white dark:bg-slate-800 text-ink dark:text-white"
              />
              <span id="lp-outside-help" className="text-sm text-ink-muted mt-0.5 block">
                {tp('What you have lent on other P2P platforms. It counts towards your overall limit.')}
              </span>
            </div>

            <div>
              <label htmlFor="lp-risk" className="block text-sm font-medium text-ink-soft mb-1">{tp('Your risk appetite')}</label>
              <select
                id="lp-risk"
                aria-describedby="lp-risk-help"
                value={riskProfile}
                onChange={(e) => setRiskProfile(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-rule dark:border-slate-800 bg-white dark:bg-slate-800 text-ink dark:text-white"
              >
                <option value="CONSERVATIVE">{tp("Cautious (mostly grade A)")}</option>
                <option value="MODERATE">{tp("Balanced (grades A and B)")}</option>
                <option value="AGGRESSIVE">{tp("Adventurous (all grades, including higher risk)")}</option>
              </select>
              <span id="lp-risk-help" className="text-sm text-ink-muted mt-0.5 block">
                {tp('For your own reference. It never picks or funds loans for you.')}
              </span>
            </div>

            <div className="pt-2">
              <button
                type="submit"
                disabled={saving}
                className="w-full py-2.5 px-4 rounded-lg text-sm font-semibold bg-brand-600 text-white hover:bg-brand-700 flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Save className="w-4 h-4" aria-hidden="true" />
                {saving ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
