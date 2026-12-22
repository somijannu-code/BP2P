'use client';
import { useI18n } from '@/lib/i18n/client';

// =============================================================================
// Phase 58.6 (ADR-001): KYC outcome shown to the customer after onboarding.
// Shows the TRUE status (verified vs under review vs rejected) and plain-language
// identity reasons. AML screening outcomes (sanctions / PEP / EDD) are never
// disclosed to the customer (PMLA tipping-off): they appear only as a generic
// "standard compliance check".
// =============================================================================

import React from 'react';
import { CheckCircle2, Clock, XCircle } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { formatPersonName } from '@/lib/ui/format';

export interface KycOutcome {
  status?: string;
  identityVerification?: {
    decision?: 'AUTO_VERIFIED' | 'EXCEPTION';
    reviewReasons?: string[];
    exceptionReasons?: string[];
    identity?: {
      fullLegalName?: string;
      panMasked?: string;
      aadhaarMasked?: string;
      source?: string;
      mode?: string;
    };
  };
}

const REASON_TEXT: Record<string, string> = {
  PAN_NOT_FOUND: 'We could not find this PAN with the Income Tax Department. Check the PAN and try again.',
  PAN_PROVIDER_UNAVAILABLE: 'The PAN verification service was unavailable. A KYC officer will complete the check.',
  PAN_NOT_INDIVIDUAL: 'This PAN belongs to a company or other entity. Use your personal PAN.',
  PAN_INOPERATIVE: 'This PAN is inoperative with the Income Tax Department.',
  PAN_AADHAAR_NOT_LINKED: 'This PAN is not linked to an Aadhaar number.',
  ALTERNATE_KYC_ROUTE_REQUIRED: 'You chose not to use Aadhaar. A KYC officer will contact you to verify another document.',
  AADHAAR_EDOCUMENT_NOT_AVAILABLE: 'We could not retrieve your Aadhaar from DigiLocker.',
  AADHAAR_PROVIDER_UNAVAILABLE: 'DigiLocker was unavailable. A KYC officer will complete the check.',
  AADHAAR_SIGNATURE_INVALID: 'The digital signature on the Aadhaar document could not be validated.',
  NAME_MISMATCH: 'The names on your PAN and Aadhaar do not match closely enough.',
  DOB_MISMATCH: 'The dates of birth on your PAN and Aadhaar are different.',
  DOB_UNAVAILABLE: 'We could not confirm your date of birth.',
  AGE_BELOW_MINIMUM: 'You must be at least 18 years old to use Bankscart.',
  LIVE_PHOTO_NOT_CAPTURED: 'No live photo was taken.',
  FACE_MISMATCH: 'Your live photo did not match your Aadhaar photo.',
  FACE_MATCH_PROVIDER_UNAVAILABLE: 'Photo matching was unavailable. A KYC officer will complete the check.',
  FACE_MATCH_NOT_PERFORMED: 'Photo matching could not be completed.',
  PAN_ALREADY_REGISTERED: 'This PAN is already registered to another Bankscart account.',
};

const GENERIC_COMPLIANCE = 'Your application needs a standard compliance check by our team.';

/** Customer-safe reason text. AML screening codes are never revealed (tipping-off). */
export function customerReasonText(code: string): string {
  if (/^(SANCTIONS_|PEP_|EDD_)/.test(code)) return GENERIC_COMPLIANCE;
  return REASON_TEXT[code] || GENERIC_COMPLIANCE;
}

export function KycOutcomePanel({ outcome }: { outcome: KycOutcome }) {
  const { tp } = useI18n();
  const status = outcome.status || 'UNKNOWN';
  const verified = status === 'KYC_VERIFIED';
  const rejected = status === 'KYC_REJECTED';
  const reasons = Array.from(
    new Set((outcome.identityVerification?.reviewReasons || outcome.identityVerification?.exceptionReasons || []).map(customerReasonText))
  );
  const id = outcome.identityVerification?.identity;

  return (
    <div className="space-y-4" role="status" aria-live="polite">
      <div className="flex items-start gap-3">
        <span
          className={
            'w-10 h-10 rounded-full flex items-center justify-center shrink-0 ' +
            (verified
              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400'
              : rejected
              ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-400'
              : 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-400')
          }
          aria-hidden="true"
        >
          {verified ? <CheckCircle2 className="w-5 h-5" /> : rejected ? <XCircle className="w-5 h-5" /> : <Clock className="w-5 h-5" />}
        </span>
        <div className="min-w-0">
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
            {verified ? 'Your identity is verified' : rejected ? 'We could not verify your identity' : 'Your application is under review'}
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 max-w-prose">
            {verified
              ? 'KYC is complete. You can continue to your portal.'
              : rejected
              ? 'A KYC officer reviewed your application. Contact support if you would like to reapply.'
              : 'A KYC officer will review your application, usually within one working day. We will notify you when it is done.'}
          </p>
        </div>
      </div>

      {!verified && reasons.length > 0 && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 p-4">
          <h4 className="text-xs font-semibold text-amber-900 dark:text-amber-200 mb-2">{tp('What needs attention')}</h4>
          <ul className="list-disc pl-5 space-y-1 text-xs text-amber-900 dark:text-amber-100">
            {reasons.map((r) => (
              <li key={r} className="[overflow-wrap:anywhere]">
                {r}
              </li>
            ))}
          </ul>
        </div>
      )}

      {id && (
        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
          <table className="w-full text-xs">
            <caption className="sr-only">{tp('Verified identity details')}</caption>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {id.fullLegalName && (
                <tr>
                  <th scope="row" className="p-3 text-left font-semibold text-slate-500">{tp("Name (verified)")}</th>
                  <td className="p-3 text-right text-slate-900 dark:text-slate-100 [overflow-wrap:anywhere]">{formatPersonName(id.fullLegalName)}</td>
                </tr>
              )}
              {id.panMasked && (
                <tr>
                  <th scope="row" className="p-3 text-left font-semibold text-slate-500">{tp('PAN')}</th>
                  <td className="p-3 text-right font-mono text-slate-900 dark:text-slate-100">{id.panMasked}</td>
                </tr>
              )}
              <tr>
                <th scope="row" className="p-3 text-left font-semibold text-slate-500">{tp('Aadhaar')}</th>
                <td className="p-3 text-right font-mono text-slate-900 dark:text-slate-100">{id.aadhaarMasked || 'Not used'}</td>
              </tr>
              <tr>
                <th scope="row" className="p-3 text-left font-semibold text-slate-500">{tp('KYC status')}</th>
                <td className="p-3 text-right">
                  <Badge variant={verified ? 'success' : rejected ? 'danger' : 'warning'} size="sm" dot>
                    {verified ? 'Verified' : rejected ? 'Rejected' : 'Under review'}
                  </Badge>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {id?.mode === 'SANDBOX' && (
        <p className="text-xs text-slate-500 dark:text-slate-400">{tp('Sandbox: identity data is synthetic test data.')}</p>
      )}
    </div>
  );
}
