import { NextRequest, NextResponse } from 'next/server';
import { redactInternal } from '@/lib/http/safe-error';
import { PostgresConnectionManager } from '@/db/client';
import { RBACGuard } from '@/lib/auth/rbac';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(request);
    if (!auth || !auth.userId) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }

    const db = await PostgresConnectionManager.getClient();
    const url = new URL(request.url);
    const filterRecipient = url.searchParams.get('recipientId');

    const isAdminOrOps = auth.role === 'ADMIN' || auth.isOperations || auth.isCompliance;

    // Strict ownership: non-admin callers can ONLY fetch their own notifications
    let recipientId = Number(auth.userId);
    if (filterRecipient && isAdminOrOps) {
      recipientId = Number(filterRecipient);
    }

    let query = `
      SELECT id, recipient_id, title, message, category, action_url, is_read, created_at
      FROM in_app_notifications
    `;
    const params: any[] = [];

    if (!isAdminOrOps || filterRecipient) {
      query += ` WHERE recipient_id = $1`;
      params.push(recipientId);
    }

    query += ` ORDER BY created_at DESC LIMIT 50;`;

    const res = await db.query(query, params);

    // Calculate unread count
    const unreadCount = res.rows.filter((r: any) => !r.is_read).length;

    return NextResponse.json({
      success: true,
      count: res.rows.length,
      unreadCount,
      notifications: res.rows.map((r: any) => ({
        id: r.id.toString(),
        recipientId: r.recipient_id.toString(),
        title: r.title,
        message: r.message,
        category: r.category,
        actionUrl: r.action_url,
        isRead: r.is_read,
        createdAt: r.created_at,
      })),
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: redactInternal(err.message) }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(request);
    if (!auth || !auth.userId) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }

    const body = await request.json();
    const db = await PostgresConnectionManager.getClient();
    const isAdminOrOps = auth.role === 'ADMIN' || auth.isOperations || auth.isCompliance;

    // Mark all as read
    if (body.all) {
      const targetRecipientId = isAdminOrOps && body.recipientId
        ? Number(body.recipientId)
        : Number(auth.userId);

      await db.query(
        `UPDATE in_app_notifications SET is_read = TRUE WHERE recipient_id = $1;`,
        [targetRecipientId]
      );
      return NextResponse.json({ success: true, message: 'All notifications marked as read' });
    }

    // Mark single notification as read
    if (!body.id) {
      return NextResponse.json({ success: false, error: 'Notification ID is required' }, { status: 400 });
    }

    const notifId = body.id.toString();

    // Verify existence & ownership
    const notifRes = await db.query(
      `SELECT id, recipient_id FROM in_app_notifications WHERE id = $1;`,
      [notifId]
    );

    if (notifRes.rows.length === 0) {
      return NextResponse.json({ success: false, error: 'Notification not found' }, { status: 404 });
    }

    const notif = notifRes.rows[0];
    if (!isAdminOrOps && Number(notif.recipient_id) !== Number(auth.userId)) {
      return NextResponse.json(
        { success: false, error: 'Forbidden: You cannot mark another user’s notification as read' },
        { status: 403 }
      );
    }

    await db.query(`UPDATE in_app_notifications SET is_read = TRUE WHERE id = $1;`, [notifId]);
    return NextResponse.json({ success: true, message: 'Notification marked as read' });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: redactInternal(err.message) }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(request);
    if (!auth || !auth.userId) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }

    const body = await request.json();
    const db = await PostgresConnectionManager.getClient();
    const isAdminOrOps = auth.role === 'ADMIN' || auth.isOperations || auth.isCompliance;

    // Prevent non-admin callers from injecting notifications for other participants
    let recipientId = Number(auth.userId);
    if (body.recipientId && isAdminOrOps) {
      recipientId = Number(body.recipientId);
    } else if (body.recipientId && Number(body.recipientId) !== Number(auth.userId)) {
      return NextResponse.json(
        { success: false, error: 'Forbidden: Cannot create notifications for other users' },
        { status: 403 }
      );
    }

    const title = body.title || 'Platform Notification';
    const message = body.message || 'You have a new update';
    const category = body.category || 'APPLICATION';
    const actionUrl = body.actionUrl || null;

    const res = await db.query(
      `INSERT INTO in_app_notifications (recipient_id, title, message, category, action_url, is_read, created_at)
       VALUES ($1, $2, $3, $4, $5, FALSE, CURRENT_TIMESTAMP)
       RETURNING id, recipient_id, title, message, category, action_url, is_read, created_at;`,
      [recipientId, title, message, category, actionUrl]
    );

    return NextResponse.json({
      success: true,
      notification: res.rows[0],
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: redactInternal(err.message) }, { status: 500 });
  }
}
