// =============================================================================
// Signed External Notification Delivery-Status Callback Webhook
// POST /api/v1/notifications/webhook
// Enforces HMAC-SHA256 signature + ±5m timestamp replay protection.
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/db/client';
import { NotificationProviderService } from '@/lib/notifications/provider';

export const dynamic = 'force-dynamic';

const ALLOWED_CALLBACK_STATUSES = new Set(['DELIVERED', 'BOUNCED', 'FAILED', 'DROPPED', 'DEFERRED']);

export async function POST(req: NextRequest) {
  const secret = (process.env.NOTIFICATION_WEBHOOK_SECRET || '').trim();
  if (!secret) {
    return NextResponse.json(
      {
        success: false,
        status: 'NOT_CONFIGURED',
        error: 'NOTIFICATION_WEBHOOK_SECRET is not configured.',
      },
      { status: 503 }
    );
  }

  const rawBody = await req.text();
  const verification = NotificationProviderService.verifyDeliveryCallback({
    rawBody,
    timestampHeader: req.headers.get('x-notification-timestamp'),
    signatureHeader: req.headers.get('x-notification-signature'),
    secret,
  });

  if (!verification.valid) {
    return NextResponse.json(
      {
        success: false,
        code: verification.error,
        error: 'Invalid or stale notification delivery callback signature.',
      },
      { status: 401 }
    );
  }

  let payload: any;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ success: false, error: 'Malformed JSON payload.' }, { status: 400 });
  }

  const status = String(payload.status || '').toUpperCase();
  if (!ALLOWED_CALLBACK_STATUSES.has(status)) {
    return NextResponse.json(
      { success: false, error: `Unsupported delivery callback status '${status}'.` },
      { status: 400 }
    );
  }

  const db = await getDb();
  const service = new NotificationProviderService(db);
  const result = await service.recordDeliveryCallback({
    providerMessageId: payload.providerMessageId || payload.messageId,
    deliveryUuid: payload.deliveryUuid,
    callbackStatus: status as any,
    failureReason: payload.failureReason ? String(payload.failureReason).slice(0, 250) : undefined,
  });

  if (!result.updated) {
    return NextResponse.json(
      { success: false, code: 'DELIVERY_NOT_FOUND', error: 'No matching notification delivery log found.' },
      { status: 404 }
    );
  }

  return NextResponse.json({
    success: true,
    deliveryUuid: result.deliveryUuid,
    callbackStatus: status,
  });
}
