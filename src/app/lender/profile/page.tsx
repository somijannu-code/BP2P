'use client';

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
  ModelABanner,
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

export default function LenderProfilePage() {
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
        if (!data.success) throw new Error(data.error || 'Failed to load profile');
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
        throw new Error(data.error || 'Failed to update profile.');
      }

      setSaveSuccess('Lender preferences and nominee details updated successfully.');
      fetchProfile();
    } catch (err: any) {
      setSaveError(err.message);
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
        title="Failed to load profile"
        message={error || 'Unable to load profile data.'}
        onRetry={fetchProfile}
      />
    );
  }

  return (
    <div className="space-y-6">
      <LenderPageHeader
        title="Lender Profile & Investor Governance"
        description="Maintain legal identity, statutory investor classification, nominee details, and cross-platform P2P exposure self-declarations."
        badge={<KycStatusIndicator status={profile.kycStatus} />}
        breadcrumbs={[{ label: 'Lender Profile' }]}
      />

      <ModelABanner />

      {saveSuccess && (
        <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{saveSuccess}</span>
        </div>
      )}

      {saveError && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{saveError}</span>
        </div>
      )}

      {/* Two Columns: Verified Read-Only vs Editable Preferences */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Left Column: Verified Identity & Bank Account (Read-Only) */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5 shadow-2xs">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <ShieldCheck className="w-4 h-4 text-indigo-600" />
            Statutory Identity & Escrow Bank Account
          </h2>

          <div className="space-y-3 text-xs">
            <div className="flex justify-between py-2 border-b border-slate-50 dark:border-slate-800">
              <span className="text-slate-500">Legal Name</span>
              <span className="font-bold text-slate-800 dark:text-slate-200">{profile.fullName}</span>
            </div>
            <div className="flex justify-between py-2 border-b border-slate-50 dark:border-slate-800">
              <span className="text-slate-500">Investor Classification</span>
              <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                {profile.lenderType?.replace(/_/g, ' ') || 'INDIVIDUAL LENDER'}
              </span>
            </div>
            <div className="flex justify-between py-2 border-b border-slate-50 dark:border-slate-800">
              <span className="text-slate-500">Email Address</span>
              <span className="font-mono text-slate-700 dark:text-slate-300">{profile.email}</span>
            </div>
            <div className="flex justify-between py-2 border-b border-slate-50 dark:border-slate-800">
              <span className="text-slate-500">PAN Number (Masked)</span>
              <span className="font-mono font-bold text-slate-900 dark:text-white">
                {profile.panMasked || 'Not Verified'}
              </span>
            </div>
            <div className="flex justify-between py-2 border-b border-slate-50 dark:border-slate-800">
              <span className="text-slate-500">Aadhaar Last 4</span>
              <span className="font-mono font-bold text-slate-900 dark:text-white">
                {profile.aadhaarLast4 ? `XXXX-XXXX-${profile.aadhaarLast4}` : 'Not Provided'}
              </span>
            </div>
            <div className="flex justify-between py-2 border-b border-slate-50 dark:border-slate-800">
              <span className="text-slate-500">Linked Bank Account</span>
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                {profile.bankAccount?.accountNumberMasked
                  ? `${profile.bankAccount?.bankName || 'Verified Bank'} (${profile.bankAccount.accountNumberMasked})`
                  : 'Not Linked'}
              </span>
            </div>
            <div className="flex justify-between py-2 border-b border-slate-50 dark:border-slate-800">
              <span className="text-slate-500">Bank Penny-Drop Status</span>
              {profile.bankAccount?.isVerified ? (
                <span className="font-bold text-emerald-600 dark:text-emerald-400">✓ Verified (Sandbox Simulated)</span>
              ) : (
                <span className="font-semibold text-amber-600 dark:text-amber-400">Pending Verification</span>
              )}
            </div>
            <div className="flex justify-between py-2">
              <span className="text-slate-500">CA Net Worth Certification</span>
              <span className="font-bold text-slate-800 dark:text-slate-200">
                {profile.caCertificate?.hasValidCertificate ? (
                  <span className="text-emerald-600 dark:text-emerald-400">✓ Verified (Up to ₹50L Cap)</span>
                ) : (
                  <span className="text-slate-500">
                    {profile.caCertificate?.verificationStatus || 'UNVERIFIED'} (Standard ₹10L Cap)
                  </span>
                )}
              </span>
            </div>
          </div>
        </div>

        {/* Right Column: Editable Nominee & Investor Preferences */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-2xs">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <Heart className="w-4 h-4 text-rose-500" />
            Nominee Details & Self-Declarations
          </h2>

          <form onSubmit={handleSaveProfile} className="space-y-4 text-xs">
            <div>
              <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Mobile Number</label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Nominee Full Legal Name</label>
              <input
                type="text"
                placeholder="e.g. Priya Sharma"
                value={nomineeName}
                onChange={(e) => setNomineeName(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Relationship</label>
                <select
                  value={nomineeRelationship}
                  onChange={(e) => setNomineeRelationship(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                >
                  <option value="">Select Relationship</option>
                  <option value="SPOUSE">Spouse</option>
                  <option value="CHILD">Child</option>
                  <option value="PARENT">Parent</option>
                  <option value="SIBLING">Sibling</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Nominee Contact</label>
                <input
                  type="text"
                  placeholder="+91 98765 43210"
                  value={nomineeContact}
                  onChange={(e) => setNomineeContact(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                Declared Outside P2P Exposure (₹)
              </label>
              <input
                type="number"
                min={0}
                value={outsideExposureRupees}
                onChange={(e) => setOutsideExposureRupees(e.target.value)}
                placeholder="0"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
              />
              <span className="text-[10px] text-slate-400 mt-0.5 block">
                Unverified self-declaration of active exposure on other NBFC-P2P platforms under RBI Paragraph 26.
              </span>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Risk Tolerance Profile</label>
              <select
                value={riskProfile}
                onChange={(e) => setRiskProfile(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
              >
                <option value="CONSERVATIVE">Conservative (Prime Grade A only)</option>
                <option value="MODERATE">Moderate (Grades A & B)</option>
                <option value="AGGRESSIVE">Aggressive (High Yield Across All Grades)</option>
              </select>
            </div>

            <div className="pt-2">
              <button
                type="submit"
                disabled={saving}
                className="w-full py-2.5 px-4 rounded-lg text-xs font-bold bg-indigo-600 text-white hover:bg-indigo-700 transition-colors shadow-2xs flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? 'Saving Preferences...' : 'Save Profile Preferences'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
