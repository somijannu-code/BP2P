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
  DollarSign,
  CheckCircle2
} from 'lucide-react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input, Select } from '@/components/ui/Input';
import { PageHeader } from '@/components/layout/PageHeader';
import { formatRupees } from '@/lib/utils';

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
        throw new Error("Statutory Limit Breach: Aggregate P2P investment cannot exceed ₹50,00,000 across all platforms (RBI Paragraph 26).");
      }

      if (requiresCaCert && !formData.hasCaCertificate) {
        throw new Error("CA Net-Worth Certificate is mandatory for investments exceeding ₹10,00,000 (RBI Paragraph 26).");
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

  const stepLabels = [
    'Investor Identity',
    'Exposure & CA Net Worth',
    'Nominee & Risk Declaration',
    'Verification Summary',
  ];

  return (
    <div className="space-y-6 max-w-3xl mx-auto">
      <PageHeader
        title="Lender Suitability & Exposure Certification"
        description="RBI Master Direction 2025 Paragraph 26 prudential limits and CA Net Worth certificate verification."
        badge={
          <Badge variant="brand" size="sm">
            Model A Investor
          </Badge>
        }
      />

      {/* Progress Stepper */}
      <nav aria-label="Progress" className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
        <ol className="flex items-center justify-between gap-2 overflow-x-auto">
          {stepLabels.map((lbl, idx) => {
            const stepNum = idx + 1;
            const isActive = step === stepNum;
            const isDone = step > stepNum;
            return (
              <li
                key={stepNum}
                aria-current={isActive ? 'step' : undefined}
                className="flex items-center gap-2 shrink-0 text-xs"
              >
                <div
                  className={`w-6 h-6 rounded-full flex items-center justify-center font-mono font-bold text-xs ${
                    isDone
                      ? 'bg-emerald-600 text-white'
                      : isActive
                      ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                  }`}
                >
                  {isDone ? '✓' : stepNum}
                </div>
                <span className={`hidden sm:inline ${isActive ? 'font-semibold text-slate-900 dark:text-slate-100' : 'text-slate-500'}`}>
                  {lbl}
                </span>
              </li>
            );
          })}
        </ol>
      </nav>

      {error && (
        <div role="alert" className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <Card>
        <CardContent className="p-6">
          {/* Step 1: Investor Identity */}
          {step === 1 && (
            <div className="space-y-4">
              <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Investor Profile & Tax Coordinates</h3>
                <p className="text-xs text-slate-500">Legal name and direct tax coordinates matching PAN record.</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input
                  label="First Name"
                  value={formData.firstName}
                  onChange={(e) => setFormData({ ...formData, firstName: e.target.value })}
                  required
                />
                <Input
                  label="Last Name"
                  value={formData.lastName}
                  onChange={(e) => setFormData({ ...formData, lastName: e.target.value })}
                  required
                />
                <Input
                  label="Date of Birth"
                  type="date"
                  value={formData.dateOfBirth}
                  onChange={(e) => setFormData({ ...formData, dateOfBirth: e.target.value })}
                  required
                />
                <Select
                  label="Occupation / Entity Type"
                  value={formData.occupationType}
                  onChange={(e) => setFormData({ ...formData, occupationType: e.target.value })}
                >
                  <option value="BUSINESS">Business Enterprise</option>
                  <option value="SALARIED">Salaried Corporate</option>
                  <option value="PROFESSIONAL">Independent Professional</option>
                  <option value="INSTITUTIONAL">Family Office / Corporate</option>
                </Select>
                <div className="sm:col-span-2">
                  <Input
                    label="Permanent Account Number (PAN)"
                    value={formData.pan}
                    onChange={(e) => setFormData({ ...formData, pan: e.target.value.toUpperCase() })}
                    helperText="Mandatory under Section 139A of Income-tax Act, 1961"
                    required
                  />
                </div>
                <Input
                  label="Linked Bank Account Number"
                  value={formData.bankAccount}
                  onChange={(e) => setFormData({ ...formData, bankAccount: e.target.value })}
                  required
                />
                <Input
                  label="Bank IFSC Code"
                  value={formData.bankIfsc}
                  onChange={(e) => setFormData({ ...formData, bankIfsc: e.target.value.toUpperCase() })}
                  required
                />
              </div>
            </div>
          )}

          {/* Step 2: Statutory Exposure Limits & CA Net-Worth */}
          {step === 2 && (
            <div className="space-y-5">
              <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Prudential Limits & Net Worth Suitability (RBI Paragraph 26)
                </h3>
                <p className="text-xs text-slate-500">
                  Aggregate P2P lending is capped at ₹50 Lakhs across all platforms. Lending over ₹10 Lakhs mandates a practicing CA certificate.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input
                  label="Planned Investment on LenDenClub (₹)"
                  type="number"
                  value={formData.plannedExposure}
                  onChange={(e) => setFormData({ ...formData, plannedExposure: e.target.value })}
                  required
                />
                <Input
                  label="Existing Investment on Other P2P Platforms (₹)"
                  type="number"
                  value={formData.outsideExposure}
                  onChange={(e) => setFormData({ ...formData, outsideExposure: e.target.value })}
                  required
                />
              </div>

              {/* Exposure Calculation Box */}
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#0B0F19]/60 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
                <div>
                  <span className="text-slate-500 block">Total Declared Industry P2P Exposure:</span>
                  <strong className="text-base font-bold font-mono text-slate-900 dark:text-slate-100">
                    ₹{formatRupees(totalDeclaredExposure, false)}
                  </strong>
                  <span className="text-[11px] text-slate-400 block mt-0.5">
                    Statutory Platform Ceiling: ₹50,00,000 (Paragraph 26)
                  </span>
                </div>
                <Badge variant={totalDeclaredExposure > 5000000 ? 'danger' : requiresCaCert ? 'warning' : 'success'} size="sm" dot>
                  {totalDeclaredExposure > 5000000
                    ? 'Exceeds ₹50L Cap'
                    : requiresCaCert
                    ? 'CA Certificate Required (>₹10L)'
                    : 'Within Standard Limit (<=₹10L)'}
                </Badge>
              </div>

              {/* CA Certificate Section */}
              {requiresCaCert && (
                <div className="p-5 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50/50 dark:bg-amber-950/20 space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="text-xs font-bold text-amber-900 dark:text-amber-200">
                        Practicing CA Net-Worth Certificate Mandate
                      </h4>
                      <p className="text-[11px] text-amber-700 dark:text-amber-400">
                        Under RBI Directions 2025 Paragraph 26, investments exceeding ₹10L mandate a minimum net worth of ₹50,00,000 certified by a Chartered Accountant.
                      </p>
                    </div>
                  </div>

                  <label className="flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-slate-800 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={formData.hasCaCertificate}
                      onChange={(e) => setFormData({ ...formData, hasCaCertificate: e.target.checked })}
                      className="rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                    />
                    <span>I have a valid Chartered Accountant Net-Worth Certificate ($\ge ₹50,00,000$)</span>
                  </label>

                  {formData.hasCaCertificate && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-amber-200 dark:border-amber-900/60">
                      <Input
                        label="ICAI Unique Document Identification Number (UDIN)"
                        value={formData.caUdin}
                        onChange={(e) => setFormData({ ...formData, caUdin: e.target.value })}
                        required
                      />
                      <Input
                        label="CA ICAI Membership Number"
                        value={formData.caMembershipNumber}
                        onChange={(e) => setFormData({ ...formData, caMembershipNumber: e.target.value })}
                        required
                      />
                      <Input
                        label="Certified Net-Worth Amount (₹)"
                        type="number"
                        value={formData.caCertifiedNetWorth}
                        onChange={(e) => setFormData({ ...formData, caCertifiedNetWorth: e.target.value })}
                        required
                      />
                      <Input
                        label="Certificate Issue Date"
                        type="date"
                        value={formData.caCertIssueDate}
                        onChange={(e) => setFormData({ ...formData, caCertIssueDate: e.target.value })}
                        required
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Step 3: Nominee & Risk Declaration */}
          {step === 3 && (
            <div className="space-y-5">
              <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Escrow Nominee & Statutory Risk Declaration (RBI Paragraph 46)
                </h3>
                <p className="text-xs text-slate-500">
                  Beneficiary details and explicit acknowledgment of unsecured peer-to-peer credit risk.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <Input
                  label="Nominee Full Name"
                  value={formData.nomineeName}
                  onChange={(e) => setFormData({ ...formData, nomineeName: e.target.value })}
                  required
                />
                <Input
                  label="Nominee Relationship"
                  value={formData.nomineeRelationship}
                  onChange={(e) => setFormData({ ...formData, nomineeRelationship: e.target.value })}
                  required
                />
                <Input
                  label="Nominee Contact Number"
                  value={formData.nomineeContact}
                  onChange={(e) => setFormData({ ...formData, nomineeContact: e.target.value })}
                  required
                />
              </div>

              {/* Statutory Risk Notice under Paragraph 46 */}
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#0B0F19]/60 border border-slate-200 dark:border-slate-800 space-y-3">
                <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  Mandatory Fair Practices Code Risk Declaration (RBI Paragraph 46):
                </h4>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                  I understand that peer-to-peer lending involves unsecured lending transactions. LenDenClub does not assure the return of principal or payment of interest. In case of default by a borrower, there exists a likelihood of loss of entire principal. I acknowledge that LenDenClub does not provide any assurance or guarantee for loan recovery and does not promote P2P lending as an assured-return product.
                </p>
                <label className="flex items-center gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800 cursor-pointer text-xs font-semibold text-slate-900 dark:text-slate-100">
                  <input
                    type="checkbox"
                    checked={formData.riskAcknowledged}
                    onChange={(e) => setFormData({ ...formData, riskAcknowledged: e.target.checked })}
                    className="rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                  />
                  <span>I explicitly confirm and accept the statutory risk declaration under Paragraph 46.</span>
                </label>
              </div>
            </div>
          )}

          {/* Step 4: Verification Summary */}
          {step === 4 && (
            <div className="space-y-4 text-center py-4">
              <div className="w-12 h-12 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Lender Registration & Suitability Verified (Sandbox Testbed)
              </h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Your lender profile and Escrow 1 wallet have been provisioned under Model A operating guidelines.
              </p>

              {result && (
                <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F19]/60 max-w-lg mx-auto text-xs text-left">
                  <table className="w-full">
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      <tr>
                        <td className="p-3 font-semibold text-slate-500">Lender ID</td>
                        <td className="p-3 font-mono font-bold text-slate-900 dark:text-slate-100 text-right">{result.lenderId || 'LND-2026-001'}</td>
                      </tr>
                      <tr>
                        <td className="p-3 font-semibold text-slate-500">Onboarding Status</td>
                        <td className="p-3 text-right">
                          <Badge variant="success" size="sm" dot>{result.status}</Badge>
                        </td>
                      </tr>
                      <tr>
                        <td className="p-3 font-semibold text-slate-500">Total Approved Exposure Limit</td>
                        <td className="p-3 font-mono font-bold text-emerald-600 dark:text-emerald-400 text-right">
                          ₹{formatRupees(totalDeclaredExposure, false)}
                        </td>
                      </tr>
                      <tr>
                        <td className="p-3 font-semibold text-slate-500">CA Net Worth Certification</td>
                        <td className="p-3 text-right font-semibold">
                          {requiresCaCert ? (formData.hasCaCertificate ? 'Verified (UDIN Checked)' : 'Exempt') : 'Not Applicable (<=₹10L)'}
                        </td>
                      </tr>
                      <tr>
                        <td className="p-3 font-semibold text-slate-500">Model A Individual Selection</td>
                        <td className="p-3 text-emerald-600 dark:text-emerald-400 font-semibold text-right">
                          Enforced (Auto-invest blocked)
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </CardContent>

        <CardFooter>
          {step > 1 && step < 4 ? (
            <Button
              variant="outline"
              size="sm"
              leftIcon={<ArrowLeft className="w-3.5 h-3.5" />}
              onClick={() => setStep(step - 1)}
            >
              Previous
            </Button>
          ) : (
            <div />
          )}

          {step < 3 && (
            <Button
              variant="primary"
              size="sm"
              rightIcon={<ArrowRight className="w-3.5 h-3.5" />}
              onClick={() => setStep(step + 1)}
            >
              Next Step
            </Button>
          )}

          {step === 3 && (
            <Button
              variant="brand"
              size="sm"
              isLoading={loading}
              disabled={!formData.riskAcknowledged}
              onClick={handleSubmit}
              rightIcon={<ShieldCheck className="w-4 h-4" />}
            >
              Complete Registration & Accept Terms
            </Button>
          )}

          {step === 4 && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setStep(1)}
            >
              Start Fresh Registration
            </Button>
          )}
        </CardFooter>
      </Card>
    </div>
  );
}
