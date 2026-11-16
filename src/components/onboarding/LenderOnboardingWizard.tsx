'use client';

import React, { useState } from 'react';
import { 
  ShieldCheck, 
  AlertCircle, 
  ArrowRight, 
  ArrowLeft, 
  TrendingUp, 
  CreditCard, 
  FileCheck, 
  Lock,
  DollarSign
} from 'lucide-react';

export default function LenderOnboardingWizard() {
  const [step, setStep] = useState(1);
  const [formData, setFormData] = useState({
    firstName: 'Priya',
    lastName: 'Patel',
    dateOfBirth: '1988-11-23',
    occupationType: 'BUSINESS',
    sourceOfFunds: 'BUSINESS_PROFITS',
    pan: 'ABCDE5678F',
    bankAccount: '98765432109',
    bankIfsc: 'HDFC0000060',
    plannedExposure: '500000', // ₹5 Lakhs
    outsideExposure: '200000',  // ₹2 Lakhs
    hasCaCertificate: false,
    caUdin: '24098765AAAAAA1234',
    caMembershipNumber: '098765',
    caCertifiedNetWorth: '5000000', // ₹50 Lakhs
    caCertIssueDate: '2026-06-01',
    nomineeName: 'Vikram Patel',
    nomineeRelationship: 'Spouse',
    nomineeContact: '9876543210',
    riskAcknowledged: false,
  });

  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  const totalDeclaredExposure = (Number(formData.plannedExposure) || 0) + (Number(formData.outsideExposure) || 0);
  const requiresCaCert = totalDeclaredExposure > 1000000; // > ₹10 Lakhs

  const handleSubmit = async () => {
    setLoading(true);
    setError(null);

    try {
      if (totalDeclaredExposure > 5000000) {
        throw new Error("Statutory Limit Breach: Aggregate P2P investment cannot exceed ₹50,00,000 across all platforms.");
      }

      if (requiresCaCert && !formData.hasCaCertificate) {
        throw new Error("CA Net-Worth Certificate is mandatory for investments exceeding ₹10,00,000.");
      }

      const res = await fetch('/api/v1/onboarding/lender', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-role': 'LENDER',
          'x-user-id': '201',
        },
        body: JSON.stringify({
          participantId: 201,
          firstName: formData.firstName,
          lastName: formData.lastName,
          dateOfBirth: formData.dateOfBirth,
          occupationType: formData.occupationType,
          sourceOfFunds: formData.sourceOfFunds,
          pan: formData.pan,
          bankAccountNumber: formData.bankAccount,
          bankIfsc: formData.bankIfsc,
          plannedP2pExposurePaise: (BigInt(formData.plannedExposure) * 100n).toString(),
          declaredOutsideP2pExposurePaise: (BigInt(formData.outsideExposure) * 100n).toString(),
          hasCaNetWorthCert: formData.hasCaCertificate,
          caCertificate: formData.hasCaCertificate ? {
            caMembershipNumber: formData.caMembershipNumber,
            caUdin: formData.caUdin,
            certifiedNetWorthPaise: (BigInt(formData.caCertifiedNetWorth || 5000000) * 100n).toString(),
            issueDate: formData.caCertIssueDate,
          } : undefined,
          nomineeName: formData.nomineeName,
          nomineeRelationship: formData.nomineeRelationship,
          nomineeContact: formData.nomineeContact,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Lender onboarding failed.');
      }

      setResult(data.result);
      setStep(4);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="w-full max-w-3xl mx-auto bg-slate-900 border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-2xl">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-800 pb-5 mb-6">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-500/10 text-blue-400 border border-blue-500/20">
              Model A Lender Registration
            </span>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-mono text-slate-400 bg-slate-800 border border-slate-700">
              Sandbox Testbed
            </span>
          </div>
          <h2 className="text-xl font-bold text-white mt-1">Lender Suitability & Statutory Exposure Verification</h2>
          <p className="text-xs text-slate-400">
            Fulfills RBI Master Directions §7 (Max ₹50L aggregate cap & CA net-worth certification)
          </p>
        </div>
        <div className="text-right">
          <span className="text-xs font-mono text-slate-400">Step {step} of 4</span>
          <div className="w-24 h-1.5 bg-slate-800 rounded-full mt-1 overflow-hidden">
            <div 
              className="h-full bg-blue-500 transition-all duration-300"
              style={{ width: `${(step / 4) * 100}%` }}
            />
          </div>
        </div>
      </div>

      {error && (
        <div className="mb-6 p-4 rounded-xl bg-red-500/10 border border-red-500/30 flex items-start gap-3 text-red-400 text-xs">
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
          <div>
            <strong>Compliance Alert:</strong> {error}
          </div>
        </div>
      )}

      {/* Step 1: Investor Coordinates */}
      {step === 1 && (
        <div className="space-y-4">
          <h3 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-blue-400" /> Investor Profile & Nominee Information
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-medium text-slate-400 block mb-1">First Legal Name</label>
              <input
                type="text"
                value={formData.firstName}
                onChange={e => setFormData({ ...formData, firstName: e.target.value })}
                className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-white focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-400 block mb-1">Last Legal Name</label>
              <input
                type="text"
                value={formData.lastName}
                onChange={e => setFormData({ ...formData, lastName: e.target.value })}
                className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-white focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-400 block mb-1">Nominee Full Name</label>
              <input
                type="text"
                value={formData.nomineeName}
                onChange={e => setFormData({ ...formData, nomineeName: e.target.value })}
                className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-white focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-400 block mb-1">Nominee Relationship</label>
              <select
                value={formData.nomineeRelationship}
                onChange={e => setFormData({ ...formData, nomineeRelationship: e.target.value })}
                className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-white focus:outline-none focus:border-blue-500"
              >
                <option value="Spouse">Spouse</option>
                <option value="Parent">Parent</option>
                <option value="Child">Child</option>
                <option value="Sibling">Sibling</option>
              </select>
            </div>
          </div>
        </div>
      )}

      {/* Step 2: Statutory Exposure Declaration */}
      {step === 2 && (
        <div className="space-y-4">
          <h3 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
            <DollarSign className="w-4 h-4 text-blue-400" /> P2P Exposure Cap & Net-Worth Certification
          </h3>
          <div className="p-3.5 bg-blue-500/10 border border-blue-500/20 rounded-xl text-xs text-blue-300">
            <strong>Statutory Exposure Rules (RBI NBFC-P2P Directions §7):</strong>
            <ul className="list-disc pl-5 mt-1 space-y-1">
              <li>Aggregate investment across ALL peer-to-peer platforms cannot exceed <strong>₹50,00,000</strong>.</li>
              <li>Investments above <strong>₹10,00,000</strong> mandate a certified Chartered Accountant Net-Worth Certificate (minimum ₹50 Lakhs).</li>
            </ul>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-medium text-slate-400 block mb-1">Planned Investment on Platform (INR)</label>
              <input
                type="number"
                value={formData.plannedExposure}
                onChange={e => setFormData({ ...formData, plannedExposure: e.target.value })}
                className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm font-mono text-white focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-400 block mb-1">Active Exposure on Other P2P Platforms (INR)</label>
              <input
                type="number"
                value={formData.outsideExposure}
                onChange={e => setFormData({ ...formData, outsideExposure: e.target.value })}
                className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm font-mono text-white focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div className="p-3 bg-slate-800/60 rounded-xl border border-slate-700 flex justify-between items-center text-xs">
            <span className="text-slate-400">Total Declared Industry Exposure:</span>
            <span className={`font-mono font-bold ${totalDeclaredExposure > 5000000 ? 'text-red-400' : 'text-emerald-400'}`}>
              ₹{(totalDeclaredExposure).toLocaleString('en-IN')} / ₹50,00,000 Max
            </span>
          </div>

          {requiresCaCert && (
            <div className="p-4 bg-amber-500/10 border border-amber-500/30 rounded-xl space-y-3 text-xs text-amber-300">
              <div className="flex items-center gap-2 font-semibold text-amber-200">
                <FileCheck className="w-4 h-4 text-amber-400" /> Statutory CA Net-Worth Certificate Mandatory (RBI Paragraph 26)
              </div>
              <p className="text-slate-300">
                Under Paragraph 26 of the RBI NBFC-P2P Directions 2025 (RBI/DOR/2025-26/370), since your aggregate P2P exposure 
                exceeds ₹10,00,000, you must provide a certificate from a practicing Chartered Accountant certifying a 
                minimum net worth of <strong className="text-white">₹50,00,000</strong>.
              </p>
              
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <div>
                  <label className="text-[11px] font-medium text-slate-300 block mb-1">ICAI UDIN (18 Characters)</label>
                  <input
                    type="text"
                    value={formData.caUdin}
                    onChange={e => setFormData({ ...formData, caUdin: e.target.value.toUpperCase() })}
                    placeholder="24098765AAAAAA1234"
                    maxLength={18}
                    className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded text-xs font-mono text-white focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-medium text-slate-300 block mb-1">CA Membership Number</label>
                  <input
                    type="text"
                    value={formData.caMembershipNumber}
                    onChange={e => setFormData({ ...formData, caMembershipNumber: e.target.value })}
                    placeholder="098765"
                    className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded text-xs font-mono text-white focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-medium text-slate-300 block mb-1">Certified Net Worth (INR - Min ₹50L)</label>
                  <input
                    type="number"
                    value={formData.caCertifiedNetWorth}
                    onChange={e => setFormData({ ...formData, caCertifiedNetWorth: e.target.value })}
                    min="5000000"
                    className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded text-xs font-mono text-white focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-medium text-slate-300 block mb-1">Certificate Issue Date</label>
                  <input
                    type="date"
                    value={formData.caCertIssueDate}
                    onChange={e => setFormData({ ...formData, caCertIssueDate: e.target.value })}
                    className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded text-xs font-mono text-white focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <label className="flex items-start gap-2 mt-2 cursor-pointer text-white">
                <input
                  type="checkbox"
                  checked={formData.hasCaCertificate}
                  onChange={e => setFormData({ ...formData, hasCaCertificate: e.target.checked })}
                  className="rounded border-slate-700 text-blue-600 focus:ring-0 bg-slate-800 mt-0.5"
                />
                <span className="text-[11px] text-slate-200">
                  I solemnly affirm that the practicing Chartered Accountant certificate referenced above certifies my minimum net worth of at least ₹50,00,000, is valid within 12 months of issuance, and will be furnished upon demand.
                </span>
              </label>

              <div className="p-2 bg-slate-900/80 rounded border border-slate-800 text-[10px] text-slate-400">
                <strong>Statutory Notice:</strong> Outside-platform exposure represents an affirmative declaration by the lender. Inter-platform cross-verification is subject to customer declaration in the absence of an industry-wide centralized P2P repository.
              </div>
            </div>
          )}
        </div>
      )}

      {/* Step 3: Identity, Bank & Affirmative Consent */}
      {step === 3 && (
        <div className="space-y-4">
          <h3 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-blue-400" /> Investor Bank & Model A Risk Acknowledgment
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-medium text-slate-400 block mb-1">Permanent Account Number (PAN)</label>
              <input
                type="text"
                value={formData.pan}
                onChange={e => setFormData({ ...formData, pan: e.target.value.toUpperCase() })}
                pattern="[A-Z]{5}[0-9]{4}[A-Z]{1}"
                className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm font-mono text-white focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-400 block mb-1">Return Bank Account Number</label>
              <input
                type="text"
                value={formData.bankAccount}
                onChange={e => setFormData({ ...formData, bankAccount: e.target.value })}
                className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm font-mono text-white focus:outline-none focus:border-blue-500"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="text-xs font-medium text-slate-400 block mb-1">Bank IFSC Code</label>
              <input
                type="text"
                value={formData.bankIfsc}
                onChange={e => setFormData({ ...formData, bankIfsc: e.target.value.toUpperCase() })}
                className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm font-mono text-white focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div className="p-4 bg-slate-800/80 border border-slate-700 rounded-xl space-y-2 text-xs">
            <div className="flex items-center gap-2 font-semibold text-slate-200">
              <Lock className="w-4 h-4 text-blue-400" /> Model A Capital-at-Risk Acknowledgment
            </div>
            <p className="text-slate-400">
              Peer-to-peer lending is an unhedged, non-deposit debt product. The platform does not guarantee returns or provide credit insurance. Each loan slice (max ₹50,000 per borrower) requires explicit manual selection.
            </p>
            <label className="flex items-start gap-2.5 pt-2 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={formData.riskAcknowledged}
                onChange={e => setFormData({ ...formData, riskAcknowledged: e.target.checked })}
                className="mt-0.5 rounded border-slate-700 text-blue-600 focus:ring-0 bg-slate-800"
              />
              <span>I affirmatively acknowledge the statutory risk warning and confirm that all investments will be explicitly authorized on a slice-by-slice basis under Model A rules.</span>
            </label>
          </div>
        </div>
      )}

      {/* Step 4: Verification Result */}
      {step === 4 && (
        <div className="space-y-4 text-center py-4">
          <div className="w-16 h-16 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 flex items-center justify-center mx-auto mb-2">
            <ShieldCheck className="w-8 h-8" />
          </div>
          <h3 className="text-lg font-bold text-white">Lender Onboarding & KYC Completed</h3>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            Your investor account is now active under Model A manual marketplace guidelines.
          </p>

          {result && (
            <div className="bg-slate-800/60 border border-slate-700/80 rounded-xl p-4 text-left max-w-lg mx-auto text-xs space-y-2 font-mono">
              <div className="flex justify-between border-b border-slate-700 pb-1.5">
                <span className="text-slate-400">Investor Status:</span>
                <span className="text-emerald-400 font-bold">{result.status}</span>
              </div>
              <div className="flex justify-between border-b border-slate-700 pb-1.5">
                <span className="text-slate-400">Declared Exposure:</span>
                <span className="text-white">₹{(Number(result.statutoryCompliance?.totalDeclaredExposurePaise) / 100).toLocaleString('en-IN')}</span>
              </div>
              <div className="flex justify-between border-b border-slate-700 pb-1.5">
                <span className="text-slate-400">Statutory Cap Compliance:</span>
                <span className="text-emerald-400">VERIFIED (&le; ₹50L Cap)</span>
              </div>
              <div className="flex justify-between border-b border-slate-700 pb-1.5">
                <span className="text-slate-400">CA Certificate:</span>
                <span className="text-blue-400">{result.statutoryCompliance?.caCertificateRequired ? 'Verified' : 'Not Required (&le; ₹10L)'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Marketplace Access:</span>
                <span className="text-emerald-400 font-bold">Model A Enabled</span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Footer Navigation */}
      <div className="flex items-center justify-between border-t border-slate-800 pt-5 mt-6">
        {step > 1 && step < 4 ? (
          <button
            onClick={() => setStep(prev => prev - 1)}
            className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back
          </button>
        ) : (
          <div />
        )}

        {step < 3 && (
          <button
            onClick={() => setStep(prev => prev + 1)}
            className="px-5 py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ml-auto"
          >
            Next <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}

        {step === 3 && (
          <button
            onClick={handleSubmit}
            disabled={loading || !formData.riskAcknowledged}
            className="px-6 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ml-auto disabled:opacity-50"
          >
            {loading ? 'Validating Exposure...' : 'Complete Lender Registration'}
          </button>
        )}

        {step === 4 && (
          <button
            onClick={() => setStep(1)}
            className="px-5 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs font-semibold mx-auto transition"
          >
            Start Fresh Registration
          </button>
        )}
      </div>
    </div>
  );
}
