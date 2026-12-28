// Phase 92: the system settings staff can read about, in plain words, and the rules for the few that can be
// changed. A setting not described here cannot be changed from the platform, even if its row says it can.

import { COMPANY_KEY, DETAIL_FIELDS, OFFICER_KEY, detailLines, normalizeDetails, type DetailField } from '@/lib/company/details';
import { istBusinessDate } from '@/lib/servicing/date-utils';

export const SANDBOX_BANNER_KEY = 'sandbox_maintenance_banner';
export const BANNER_MIN = 10;
export const BANNER_MAX = 160;

export interface SettingInfo {
  label: string;
  about: string;
}

const INFO: Record<string, SettingInfo> = {
  [SANDBOX_BANNER_KEY]: { label: 'Staff console notice', about: 'One extra line shown to staff at the top of every staff screen, for example during training.' },
  [COMPANY_KEY]: { label: 'Company details', about: 'Shown on every public page once a second person approves them. Enter only what is on your registration documents.' },
  [OFFICER_KEY]: { label: 'Complaint officer', about: 'The Grievance Redressal Officer shown to customers and in key fact statements. Enter a person only after the board has appointed them.' },
  rbi_p2p_exposure_caps: { label: 'RBI lending and borrowing limits', about: 'Set by the RBI NBFC-P2P Directions 2025. They cannot be changed here.' },
  operating_model: { label: 'How lending works', about: 'Each lender chooses every loan personally. No automatic matching, pooling or guarantees. This cannot be changed here.' },
};

const CAP_LABELS: Record<string, string> = {
  lenderUncertifiedCapPaise: 'Lender total without a CA certificate',
  lenderCertifiedCapPaise: 'Lender total with a CA certificate',
  singleBorrowerCapPaise: 'One lender to one borrower',
  borrowerAggregateCapPaise: 'Borrower total',
  maxTenureMonths: 'Longest loan (months)',
};

export function settingInfo(key: string, description?: string | null): SettingInfo {
  return INFO[key] || { label: key.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()), about: description || '' };
}

/** The notice staff have set, or '' while it still holds the all-capitals placeholder it was created with. */
export function noticeText(value: any): string {
  const text = String(value?.message || '').trim();
  return text === text.toUpperCase() ? '' : text;
}

export interface SettingLine { label: string; paise?: string; text?: string }

/** The setting's current value as labelled lines for the screen. */
export function settingLines(key: string, value: any): SettingLine[] {
  const v = value && typeof value === 'object' ? value : {};
  if (DETAIL_FIELDS[key]) return detailLines(key, v);
  if (key === SANDBOX_BANNER_KEY) return [{ label: 'Text shown', text: noticeText(v) || 'None yet' }];
  if (key === 'rbi_p2p_exposure_caps') {
    return Object.entries(CAP_LABELS).filter(([k]) => v[k] !== undefined).map(([k, label]) =>
      /Paise$/.test(k) ? { label, paise: String(v[k]) } : { label, text: String(v[k]) });
  }
  if (key === 'operating_model') {
    return [
      { label: 'Who chooses the loan', text: 'The lender, one loan at a time' },
      { label: 'Automatic investing', text: v.autoInvestPermitted === false ? 'Not allowed' : 'Check this setting' },
      { label: 'Pooling of lenders\u2019 money', text: v.capitalPoolingPermitted === false ? 'Not allowed' : 'Check this setting' },
      { label: 'Platform guarantee', text: v.balanceSheetGuarantee === false ? 'Not allowed' : 'Check this setting' },
    ];
  }
  return [];
}

/** True only for settings this file knows how to check. */
export function isEditableSetting(key: string): boolean {
  return key === SANDBOX_BANNER_KEY || key in DETAIL_FIELDS;
}

/** The form for a setting made of several details, with its current values. Null for the notice, which is one line. */
export function settingForm(key: string, value: any): Array<DetailField & { value: string | boolean }> | null {
  const v = value && typeof value === 'object' ? value : {};
  return DETAIL_FIELDS[key]?.map((f) => ({ ...f, value: f.type === 'confirm' ? false : String(v[f.name] ?? '') })) ?? null;
}

/**
 * Checks a proposed value and returns exactly what will be stored. The notice always stays on and must say
 * this is a sandbox: it cannot be used to make the sandbox look live.
 */
export function normalizeSettingValue(key: string, input: any): Record<string, unknown> {
  if (DETAIL_FIELDS[key]) return normalizeDetails(key, input, istBusinessDate());
  if (key !== SANDBOX_BANNER_KEY) throw new Error('SETTING_LOCKED: This setting is locked and cannot be changed from the platform.');
  const text = String(input && typeof input === 'object' ? input.message ?? '' : '').normalize('NFC').replace(/\s+/g, ' ').trim();
  if (text.length < BANNER_MIN || text.length > BANNER_MAX) throw new Error(`VALIDATION_ERROR: Write ${BANNER_MIN} to ${BANNER_MAX} characters.`);
  if (/[<>\p{Cc}\p{Cf}]/u.test(text)) throw new Error('VALIDATION_ERROR: Use plain text only.');
  if (!/sandbox/i.test(text)) throw new Error('VALIDATION_ERROR: The notice must say that this is a sandbox.');
  return { enabled: true, message: text };
}

/** Plain names for the outside services on the settings screen (the Integrations screen keeps the technical ones). */
const PROVIDER_LABELS: Record<string, string> = {
  postgresql: 'Database', redis: 'Sign-in sessions and rate limits', ops_alerts: 'Error alerts to the team', job_scheduler: 'Scheduled daily jobs',
  vault_keys: 'Encryption keys', malware_scanner: 'Virus scan of uploaded files', oidc_idp: 'Company single sign-on', apache_fineract: 'Accounting system',
  email_provider: 'Email', sms_provider: 'SMS and one-time codes', cloud_backup_storage: 'Backup storage', escrow_trustee: 'Escrow bank and trustee',
  npci_collections: 'EMI collection from bank accounts', nesl_esign: 'Electronic signing', kyc_identity_live: 'PAN and bank account checks',
  kyc_cicra_bureaus: 'DigiLocker, central KYC and credit bureaus',
};
export const providerLabel = (key: string, name?: string | null): string => PROVIDER_LABELS[key] || name || 'Other service';
