// Phase 92: emails to staff about their own access. Links are built only from the configured app address.
// With no email provider in the sandbox, a copy goes to the sandbox outbox with any link withheld, so nobody
// reading the outbox can open a colleague's set-up link. Never throws.
import crypto from 'crypto';
import type { DatabaseClient } from '@/db/client';
import { getAppConfig } from '@/config/environment';
import { NotificationProviderService } from '@/lib/notifications/provider';
import { isEmailDeliveryConfigured, type EmailDelivery } from '@/lib/notifications/auth-emails';
import { StructuredLogger } from '@/lib/infra/structured-logger';

/** The token sits after "#", which browsers never send to a server, so it stays out of access logs. */
export function staffSetupLink(rawToken: string): string {
  return `${getAppConfig().appBaseUrl.replace(/\/$/, '')}/staff-invite#token=${encodeURIComponent(rawToken)}`;
}

async function send(db: DatabaseClient, p: { email: string; templateCode: string; subject: string; lines: string[]; idempotencyKey?: string }): Promise<EmailDelivery> {
  try {
    const r = await new NotificationProviderService(db).send({
      participantId: null, channel: 'EMAIL', recipient: p.email, templateCode: p.templateCode, subject: p.subject,
      bodyText: p.lines.join('\n'), idempotencyKey: p.idempotencyKey, maxAttempts: 2,
    });
    if (r.status === 'DELIVERED' || r.status === 'QUEUED') return 'SENT';
    return r.status === 'NOT_CONFIGURED' ? 'NOT_CONFIGURED' : r.status === 'RATE_LIMITED' ? 'RATE_LIMITED' : 'FAILED';
  } catch (e: any) {
    StructuredLogger.warn('Staff email could not be sent', { templateCode: p.templateCode, reason: String(e?.message || e).slice(0, 120) });
    return isEmailDeliveryConfigured() ? 'FAILED' : 'NOT_CONFIGURED';
  }
}

export function sendSetupLinkEmail(db: DatabaseClient, p: { purpose: 'NEW_STAFF' | 'AUTHENTICATOR_RESET'; email: string; roleLabel: string; rawToken: string }): Promise<EmailDelivery> {
  const isNew = p.purpose === 'NEW_STAFF';
  return send(db, {
    email: p.email,
    templateCode: isNew ? 'AUTH_STAFF_INVITE' : 'AUTH_STAFF_AUTHENTICATOR_SETUP',
    subject: isNew ? 'Set up your Bankscart staff account' : 'Set up a new authenticator for Bankscart',
    idempotencyKey: `staff-setup:${crypto.createHash('sha256').update(p.rawToken).digest('hex').slice(0, 32)}`,
    lines: [
      isNew ? `You have been invited to join the Bankscart staff console as ${p.roleLabel}.` : 'Your old authenticator no longer works on Bankscart. Your sessions have been ended.',
      '',
      isNew
        ? 'Open this link to choose your own password and set up your authenticator app. It works once, for 24 hours:'
        : 'Open this link and enter your current password to set up a new authenticator app. It works once, for 24 hours:',
      staffSetupLink(p.rawToken),
      '',
      'Nobody at Bankscart will ask you for this link, your password or your authenticator code.',
      isNew ? "If you weren't expecting this, ignore this email." : "If you didn't ask for this, tell your administrator now.",
    ],
  });
}

const NOTICES = {
  STAFF_ROLE_CHANGED: { subject: 'Your Bankscart staff role has changed', text: 'Your role on the Bankscart staff console has changed. You have been signed out; sign in again to continue.' },
  STAFF_AUTHENTICATOR_RESET: { subject: 'Your Bankscart authenticator was reset', text: 'Two colleagues approved a reset of your authenticator. Your old one no longer works and you have been signed out. A set-up link follows separately.' },
  STAFF_AUTHENTICATOR_CHANGED: { subject: 'Your Bankscart authenticator was changed', text: 'A new authenticator app was set up for your staff account, and your other devices were signed out.' },
  STAFF_PASSWORD_CHANGED: { subject: 'Your Bankscart password was changed', text: 'The password for your staff account was just changed, and your other devices were signed out.' },
} as const;

export function sendStaffNotice(db: DatabaseClient, email: string, notice: keyof typeof NOTICES): Promise<EmailDelivery> {
  const n = NOTICES[notice];
  return send(db, { email, templateCode: notice, subject: n.subject, lines: [n.text, '', "If you didn't expect this, tell your administrator now."] });
}
