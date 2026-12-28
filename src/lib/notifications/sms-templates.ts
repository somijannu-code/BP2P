// =============================================================================
// Phase 100: the text messages Bankscart sends, in one place.
// In India every message must match a template registered on a DLT portal (TRAI rules), and must be sent with the
// company's entity ID, its sender header and that template's ID. The registered text and the sent text are both made
// from the same line here, so they cannot drift apart.
// =============================================================================
export type SmsLang = 'en' | 'hi';
export interface SmsTemplate { code: string; about: string; text: Record<SmsLang, string> }

/** {name} marks a variable. On the DLT portal each one is written {#var#}. */
export const SMS_TEMPLATES: SmsTemplate[] = [
  {
    code: 'CONTACT_CHANGE_CODE', about: 'One-time code to confirm a new mobile number',
    text: {
      en: 'Bankscart: your code is {code}. It works for 10 minutes. Do not share it with anyone, including our staff. If you did not ask for this, ignore this message.',
      hi: 'Bankscart: आपका कोड {code} है। यह 10 मिनट तक चलेगा। इसे किसी को न बताएँ, हमारी टीम को भी नहीं। अगर आपने यह नहीं माँगा, तो इसे अनदेखा करें।',
    },
  },
  {
    code: 'CONTACT_CHANGED_OLD', about: 'Warning to the old number after a change',
    text: {
      en: 'Bankscart: the mobile number on your account was changed to {number}. If this was not you, contact support straight away.',
      hi: 'Bankscart: आपके खाते का मोबाइल नंबर बदलकर {number} कर दिया गया है। अगर यह आपने नहीं किया, तो तुरंत सहायता से संपर्क करें।',
    },
  },
];

export function smsText(code: string, lang: SmsLang, vars: Record<string, string>): string {
  const t = SMS_TEMPLATES.find((x) => x.code === code);
  if (!t) throw new Error(`SMS_TEMPLATE_UNKNOWN: ${code}`);
  return t.text[lang].replace(/\{(\w+)\}/g, (_m, k) => {
    if (vars[k] === undefined) throw new Error(`SMS_TEMPLATE_VARIABLE_MISSING: ${k}`);
    return vars[k];
  });
}

/** The text to register on the DLT portal. */
export const dltText = (t: SmsTemplate, lang: SmsLang) => t.text[lang].replace(/\{\w+\}/g, '{#var#}');

export interface SmsRegistration {
  entityId: string;
  header: string;
  templates: Map<string, string>;
  /** What is still missing or malformed, by setting name. Empty means every message can be sent. */
  missing: string[];
}

/** SMS_DLT_ENTITY_ID, SMS_SENDER_ID and SMS_DLT_TEMPLATES ("CONTACT_CHANGE_CODE.en=1107…,CONTACT_CHANGE_CODE.hi=1107…"). */
export function smsRegistration(env: Record<string, string | undefined> = process.env): SmsRegistration {
  const v = (k: string) => (env[k] || '').trim();
  const missing: string[] = [];
  const entityId = v('SMS_DLT_ENTITY_ID');
  const header = v('SMS_SENDER_ID').toUpperCase();
  if (!/^\d{10,25}$/.test(entityId)) missing.push('SMS_DLT_ENTITY_ID');
  if (!/^[A-Z0-9]{3,11}$/.test(header)) missing.push('SMS_SENDER_ID');
  const templates = new Map<string, string>();
  for (const part of v('SMS_DLT_TEMPLATES').split(',')) {
    const m = /^\s*([A-Z_]+\.(?:en|hi))\s*=\s*(\d{10,25})\s*$/.exec(part);
    if (m) templates.set(m[1], m[2]);
  }
  for (const t of SMS_TEMPLATES) for (const l of ['en', 'hi']) if (!templates.has(`${t.code}.${l}`)) missing.push(`SMS_DLT_TEMPLATES ${t.code}.${l}`);
  return { entityId, header, templates, missing };
}
