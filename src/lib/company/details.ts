// Phase 100: the company's own details and its complaint officer: the fields, the checks and the wording.
// Pure (no server imports), so the staff form and the server use the same rules.
// These are statements by the company, entered by one person and approved by another. They are not regulatory evidence:
// nothing here can say or imply that Bankscart is registered with the RBI.
import { formatIndiaDate } from '@/lib/ui/format';
import { REGISTERED_NAME_LINE } from '@/lib/reporting/rbi-disclosures';

export const COMPANY_KEY = 'company_details';
export const OFFICER_KEY = 'complaint_officer';

export interface CompanyDetails { legalName: string; cin: string; registeredOffice: string; supportEmail: string; supportPhone: string }
export interface OfficerDetails { name: string; designation: string; address: string; phone: string; email: string; appointedOn: string; boardAppointed: true }

export interface DetailField { name: string; label: string; help?: string; type: 'text' | 'textarea' | 'email' | 'tel' | 'date' | 'confirm'; required: boolean; max: number }

export const DETAIL_FIELDS: Record<string, DetailField[]> = {
  [COMPANY_KEY]: [
    { name: 'legalName', label: 'Registered company name', help: 'Exactly as on the certificate of incorporation.', type: 'text', required: true, max: 120 },
    { name: 'cin', label: 'Company number (CIN)', help: '21 letters and numbers.', type: 'text', required: true, max: 21 },
    { name: 'registeredOffice', label: 'Registered office address', type: 'textarea', required: true, max: 300 },
    { name: 'supportEmail', label: 'Support email', type: 'email', required: true, max: 120 },
    { name: 'supportPhone', label: 'Support phone', type: 'tel', required: false, max: 20 },
  ],
  [OFFICER_KEY]: [
    { name: 'name', label: 'Full name', type: 'text', required: true, max: 80 },
    { name: 'designation', label: 'Job title', type: 'text', required: true, max: 80 },
    { name: 'email', label: 'Complaints email', type: 'email', required: true, max: 120 },
    { name: 'phone', label: 'Complaints phone', type: 'tel', required: true, max: 20 },
    { name: 'address', label: 'Office address', type: 'textarea', required: true, max: 300 },
    { name: 'appointedOn', label: 'Date the board appointed them', type: 'date', required: true, max: 10 },
    { name: 'boardAppointed', label: 'The board has appointed this person, and they agree to their details being published.', type: 'confirm', required: true, max: 5 },
  ],
};

const bad = (m: string): never => { throw new Error(`VALIDATION_ERROR: ${m}`); };
const CLAIM = /\bR\.?B\.?I\b|reserve bank|government|guarantee|\b(registered|approved|licen[cs]ed|regulated)\b/i;

function phone(v: string, label: string): string {
  const digits = v.replace(/[\s()-]/g, '').replace(/^\+?91(?=\d{10}$)/, '').replace(/^0(?=\d{10}$)/, '');
  // Mobile, landline with area code, or toll-free. Runs of zeros are placeholders.
  if (!/^\+?[\d\s()-]+$/.test(v) || !/^([1-9]\d{9}|1800\d{6,7})$/.test(digits) || /0{7}/.test(digits)) bad(`${label}: enter an Indian phone number with its area code.`);
  return v;
}
function email(v: string, label: string): string {
  const e = v.toLowerCase();
  if (!/^[^\s@<>"',;:]{1,64}@([a-z0-9-]+\.)+[a-z]{2,}$/.test(e)) bad(`${label}: enter a full email address.`);
  if (/[@.](example\.(com|org|net)|example|invalid|internal|test|localhost|local)$/.test(e)) bad(`${label}: this is a sample address. Enter one that people can write to.`);
  return e;
}

/**
 * Checks proposed details and returns exactly what will be stored. `{ remove: true }` or `{}` takes the details down.
 * Running it on its own result gives the same result (it runs again when the second person approves).
 */
export function normalizeDetails(key: string, input: any, today: string): Record<string, unknown> {
  const fields = DETAIL_FIELDS[key];
  if (!fields) throw new Error('SETTING_LOCKED: This setting is locked and cannot be changed from the platform.');
  const v = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  if (v.remove === true || Object.keys(v).length === 0) return {};
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    if (f.type === 'confirm') {
      if (v[f.name] !== true) bad('Confirm that the board has appointed this person.');
      out[f.name] = true;
      continue;
    }
    const raw = typeof v[f.name] === 'string' ? v[f.name] : '';
    const s = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
    if (!s) { if (f.required) bad(`${f.label}: fill this in.`); out[f.name] = ''; continue; }
    if (s.length > f.max) bad(`${f.label}: use up to ${f.max} characters.`);
    if (/[<>\p{Cc}\p{Cf}]/u.test(s)) bad(`${f.label}: use plain text only.`);
    if (/\b(to be|tba|tbd|pending|placeholder|n\/a|xxx+)\b/i.test(s)) bad(`${f.label}: enter the real details, not a placeholder.`);
    out[f.name] = f.type === 'email' ? email(s, f.label) : f.type === 'tel' ? phone(s, f.label) : s;
  }
  if (key === COMPANY_KEY) {
    const cin = String(out.cin).toUpperCase();
    if (!/^[LU]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}$/.test(cin)) bad('Company number (CIN): enter the 21-character number from the certificate of incorporation.');
    if (CLAIM.test(String(out.legalName))) bad('Registered company name: enter only the name, without any claim about registration or approval.');
    if (String(out.legalName).length < 3) bad('Registered company name: fill this in.');
    out.cin = cin;
  } else {
    if (!/\p{L}{2,}/u.test(String(out.name)) || /\d/.test(String(out.name))) bad('Full name: enter the person\u2019s name.');
    if (CLAIM.test(String(out.designation))) bad('Job title: leave out any claim about registration or approval.');
    const d = String(out.appointedOn);
    const at = new Date(`${d}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== d) bad('Date the board appointed them: enter a real date.');
    if (d > today) bad('Date the board appointed them: this can\u2019t be in the future.');
    if (d < '2000-01-01') bad('Date the board appointed them: check the year.');
  }
  return out;
}

export function detailLines(key: string, value: any): Array<{ label: string; text: string }> {
  const v = value && typeof value === 'object' ? value : {};
  if (Object.keys(v).length === 0) return [{ label: 'Details', text: 'None yet' }];
  return DETAIL_FIELDS[key].filter((f) => f.type !== 'confirm').map((f) => ({ label: f.label, text: f.type === 'date' && v[f.name] ? formatIndiaDate(String(v[f.name])) : String(v[f.name] || 'Not given') }));
}

/** What anyone may read: only approved details, and never who entered or approved them. */
export interface PublicCompany {
  company: { legalName: string; cin: string; registeredOffice: string; supportEmail: string; supportPhone: string | null } | null;
  officer: { name: string; designation: string; address: string; phone: string; email: string } | null;
}
export const NO_COMPANY: PublicCompany = { company: null, officer: null };

export function registeredNameLine(c: PublicCompany['company']): string {
  return c ? `Bankscart is run by ${c.legalName} (CIN ${c.cin}). Not yet registered with the RBI as an NBFC-P2P.` : REGISTERED_NAME_LINE;
}
