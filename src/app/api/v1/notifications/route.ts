import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { RBACGuard } from '@/lib/auth/rbac';

export async function GET(request: NextRequest) {
  try {
    const auth = RBACGuard.extractAuth(request);
    const db = await PostgresConnectionManager.getClient();

    const url = new URL(request.url);
    const filterRecipient = url.searchParams.get('recipientId');

    let recipientId = auth.userId ? Number(auth.userId) : null;
    if (filterRecipient && (auth.isOperations || auth.isCompliance || auth.role === 'ADMIN')) {
      recipientId = Number(filterRecipient);
    } else if (!recipientId) {
      // Default to persona context if unauthenticated in sandbox
      if (auth.role === 'BORROWER') recipientId = 101;
      else if (auth.role === 'LENDER') recipientId = 2;
      else recipientId = 1;
    }

    // Query notifications
    let query = `
      SELECT id, recipient_id, title, message, category, action_url, is_read, created_at
      FROM in_app_notifications
    `;
    const params: any[] = [];

    if (auth.role !== 'ADMIN' && !auth.isOperations) {
      query += ` WHERE recipient_id = $1`;
      params.push(recipientId);
    } else if (filterRecipient) {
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
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json();
    const db = await PostgresConnectionManager.getClient();

    if (body.all) {
      const recipientId = Number(body.recipientId || 101);
      await db.query(`UPDATE in_app_notifications SET is_read = TRUE WHERE recipient_id = $1;`, [recipientId]);
      return NextResponse.json({ success: true, message: 'All notifications marked as read' });
    }

    if (!body.id) {
      return NextResponse.json({ success: false, error: 'Notification ID is required' }, { status: 400 });
    }

    await db.query(`UPDATE in_app_notifications SET is_read = TRUE WHERE id = $1;`, [body.id.toString()]);
    return NextResponse.json({ success: true, message: 'Notification marked as read' });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const db = await PostgresConnectionManager.getClient();

    const recipientId = Number(body.recipientId || 101);
    const title = body.title || 'Platform Notification';
    const message = body.message || 'You have a new update';
    const category = body.category || 'SYSTEM';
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
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
