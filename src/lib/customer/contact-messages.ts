// Phase 89B: the messages of a contact change: a code to the NEW contact, and a warning to the OLD one.
// Emails go through the normal provider. No SMS provider is set up yet: in the sandbox a text message is
// kept in the staff outbox, marked as not sent; anywhere else the change is refused before it starts.
import type { DatabaseClient } from '@/db/client';
import { NotificationProviderService } from '@/lib/notifications/provider';
import { sandboxOutboxAllowed, storeSandboxSms } from '@/lib/notifications/sandbox-outbox';
import { StructuredLogger } from '@/lib/infra/structured-logger';
import { maskIndianMobile } from '@/lib/validation/indian-mobile';

export type ContactKind = 'MOBILE' | 'EMAIL';
/** SENT: handed to a real provider. SANDBOX_OUTBOX: test system; staff can read it, nobody received it. */
export type CodeDelivery = 'SENT' | 'SANDBOX_OUTBOX' | 'FAILED';

/** True when a message of this kind can reach the customer, or the sandbox outbox stands in for it. */
export function contactChannelReady(kind: ContactKind): boolean {
  if (sandboxOutboxAllowed()) return true;
  const s = NotificationProviderService.getProviderStatus();
  return kind === 'EMAIL' ? s.email.configured : s.sms.configured;
}

async function sendSms(db: DatabaseClient, p: { participantId: string; to: string; template: string; text: string; code: boolean; key: string }): Promise<CodeDelivery> {
  const r = await new NotificationProviderService(db).send({
    participantId: Number(p.participantId), channel: p.code ? 'OTP_SMS' : 'SMS', recipient: p.to, templateCode: p.template,
    bodyText: p.text, containsOtp: p.code, idempotencyKey: p.key, maxAttempts: 2,
  });
  if (r.status === 'DELIVERED' || r.status === 'QUEUED') return 'SENT';
  if (r.status !== 'NOT_CONFIGURED') return 'FAILED';
  const kept = await storeSandboxSms(db as any, {
    deliveryUuid: r.deliveryUuid, participantId: Number(p.participantId), recipient: p.to, recipientMasked: maskIndianMobile(p.to), templateCode: p.template, bodyText: p.text,
  });
  return kept ? 'SANDBOX_OUTBOX' : 'FAILED';
}

async function sendEmail(db: DatabaseClient, p: { participantId: string; to: string; template: string; subject: string; text: string; code: boolean; key: string }): Promise<CodeDelivery> {
  const r = await new NotificationProviderService(db).send({
    participantId: Number(p.participantId), channel: p.code ? 'OTP_EMAIL' : 'EMAIL', recipient: p.to, templateCode: p.template,
    subject: p.subject, bodyText: p.text, containsOtp: p.code, idempotencyKey: p.key, maxAttempts: 2,
  });
  if (r.status === 'DELIVERED' || r.status === 'QUEUED') return 'SENT';
  return r.sandboxOutbox ? 'SANDBOX_OUTBOX' : 'FAILED';
}

export async function sendContactCode(db: DatabaseClient, p: { kind: ContactKind; to: string; code: string; participantId: string; key: string; lang: 'en' | 'hi' }): Promise<CodeDelivery> {
  const text = p.lang === 'hi'
    ? `Bankscart: आपका कोड ${p.code} है। यह 10 मिनट तक चलेगा। इसे किसी को न बताएँ, हमारी टीम को भी नहीं। अगर आपने यह नहीं माँगा, तो इसे अनदेखा करें।`
    : `Bankscart: your code is ${p.code}. It works for 10 minutes. Do not share it with anyone, including our staff. If you did not ask for this, ignore this message.`;
  try {
    return p.kind === 'MOBILE'
      ? await sendSms(db, { participantId: p.participantId, to: p.to, template: 'CONTACT_CHANGE_CODE', text, code: true, key: p.key })
      : await sendEmail(db, { participantId: p.participantId, to: p.to, template: 'CONTACT_CHANGE_CODE', subject: p.lang === 'hi' ? 'आपका Bankscart कोड' : 'Your Bankscart code', text, code: true, key: p.key });
  } catch (e: any) {
    StructuredLogger.warn('Contact change code could not be sent', { kind: p.kind, reason: String(e?.message || e).slice(0, 120) });
    return 'FAILED';
  }
}

/** Warns the contact that was replaced. Never throws: the change is already done and audited. */
export async function warnOldContact(db: DatabaseClient, p: { kind: ContactKind; oldValue: string; newMasked: string; participantId: string; key: string; lang: 'en' | 'hi' }): Promise<void> {
  const text = p.lang === 'hi'
    ? `Bankscart: आपके खाते का ${p.kind === 'MOBILE' ? 'मोबाइल नंबर' : 'साइन-इन ईमेल'} बदलकर ${p.newMasked} कर दिया गया है। अगर यह आपने नहीं किया, तो तुरंत सहायता से संपर्क करें।`
    : `Bankscart: the ${p.kind === 'MOBILE' ? 'mobile number' : 'sign-in email'} on your account was changed to ${p.newMasked}. If this was not you, contact support straight away.`;
  try {
    if (p.kind === 'MOBILE') await sendSms(db, { participantId: p.participantId, to: p.oldValue, template: 'CONTACT_CHANGED_OLD', text, code: false, key: p.key });
    else await sendEmail(db, { participantId: p.participantId, to: p.oldValue, template: 'CONTACT_CHANGED_OLD', subject: p.lang === 'hi' ? 'आपका Bankscart साइन-इन ईमेल बदल गया' : 'Your Bankscart sign-in email was changed', text, code: false, key: p.key });
  } catch (e: any) {
    StructuredLogger.warn('Old contact could not be warned about a change', { kind: p.kind, reason: String(e?.message || e).slice(0, 120) });
  }
}
