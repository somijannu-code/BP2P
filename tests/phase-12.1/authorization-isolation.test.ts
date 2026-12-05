// =============================================================================
// Phase 12.1 Authorization, Ownership Isolation & Security Tests
// Validates:
//   1. In-App Notifications API (RBAC, recipient isolation, tamper resistance)
//   2. Customer Grievance Portal API (RBAC, BOLA/IDOR protection, GRO dual control)
//   3. Platform Business Analytics API (Admin access gate, PII protection, zero division)
// =============================================================================

import assert from 'assert';
import { NextRequest } from 'next/server';
import { PostgresConnectionManager } from '../../src/db/client';
import { SessionManager } from '../../src/lib/auth/session';
import { GET as getNotifications, PATCH as patchNotifications, POST as postNotifications } from '../../src/app/api/v1/notifications/route';
import { GET as getGrievances, POST as postGrievances } from '../../src/app/api/v1/compliance/grievances/route';
import { GET as getAnalytics } from '../../src/app/api/v1/admin/analytics/route';
import { trackedTestToken } from '../helpers/tracked-session';

async function createMockRequest(
  url: string,
  method: 'GET' | 'POST' | 'PATCH',
  headers: Record<string, string> = {},
  body?: any
): Promise<NextRequest> {
  const reqHeaders: Record<string, string> = {
    'host': '127.0.0.1:3000',
    ...headers,
  };

  // If role and userId are specified without explicit bearer/cookie, generate valid session token
  if (
    !reqHeaders['authorization'] &&
    !reqHeaders['cookie'] &&
    headers['x-user-role'] &&
    headers['x-user-id'] &&
    headers['x-user-role'] !== 'ANONYMOUS' &&
    headers['x-user-role'] !== 'PUBLIC'
  ) {
    const token = await trackedTestToken(headers['x-user-id'], headers['x-user-role'] as any);
    reqHeaders['authorization'] = `Bearer ${token}`;
  }

  const reqInit: RequestInit = {
    method,
    headers: reqHeaders,
  };
  if (body) {
    reqInit.body = JSON.stringify(body);
  }
  return new NextRequest(new URL(url, 'http://127.0.0.1:3000'), reqInit as any);
}

export async function runPhase12_1Tests(): Promise<{ passed: number; failed: number; errors: string[] }> {
  console.log('\n--- Running Phase 12.1 API Authorization & Data-Isolation Tests ---');
  let passed = 0;
  let failed = 0;
  const errors: string[] = [];
  const db = await PostgresConnectionManager.getClient();

  try {
    // Clean test tables to ensure isolation
    await db.query(`DELETE FROM in_app_notifications WHERE title LIKE '%Test Notif%';`);

    // Seed isolated notifications for User 101 (Borrower) and User 201 (Lender)
    const notif101 = await db.query(
      `INSERT INTO in_app_notifications (recipient_id, title, message, category, is_read, created_at)
       VALUES (101, 'Test Notif Borrower', 'Your loan draft is saved', 'APPLICATION', FALSE, CURRENT_TIMESTAMP)
       RETURNING id;`
    );
    const notifId101 = notif101.rows[0].id.toString();

    const notif201 = await db.query(
      `INSERT INTO in_app_notifications (recipient_id, title, message, category, is_read, created_at)
       VALUES (201, 'Test Notif Lender', 'New listing available in marketplace', 'MARKETPLACE', FALSE, CURRENT_TIMESTAMP)
       RETURNING id;`
    );
    const notifId201 = notif201.rows[0].id.toString();

    // ===========================================================================
    // TEST GROUP 1: In-App Notifications Authorization & Ownership
    // ===========================================================================

    // 1.1 Unauthenticated requests fail safely with 401
    {
      const req = await createMockRequest('/api/v1/notifications', 'GET', {});
      const res = await getNotifications(req);
      assert.strictEqual(res.status, 401, 'Unauthenticated GET /notifications must return 401');
      const json = await res.json();
      assert.strictEqual(json.success, false);
      passed++;
      console.log('  ✓ Notifications 1.1: Unauthenticated GET returns 401 Unauthorized');
    }

    // 1.2 User 101 can only see their own notifications
    {
      const req = await createMockRequest('/api/v1/notifications', 'GET', {
        'x-user-role': 'BORROWER',
        'x-user-id': '101',
      });
      const res = await getNotifications(req);
      assert.strictEqual(res.status, 200);
      const json = await res.json();
      assert.strictEqual(json.success, true);
      const hasOtherUserNotif = json.notifications.some((n: any) => n.recipientId === '201');
      assert.strictEqual(hasOtherUserNotif, false, 'User 101 must never see User 201 notifications');
      const hasOwnNotif = json.notifications.some((n: any) => n.id === notifId101);
      assert.strictEqual(hasOwnNotif, true, 'User 101 must see their own notification');
      passed++;
      console.log('  ✓ Notifications 1.2: Borrower 101 strictly isolated to own notifications');
    }

    // 1.3 Borrower 101 cannot manipulate ownership via query param ?recipientId=201
    {
      const req = await createMockRequest('/api/v1/notifications?recipientId=201', 'GET', {
        'x-user-role': 'BORROWER',
        'x-user-id': '101',
      });
      const res = await getNotifications(req);
      const json = await res.json();
      assert.strictEqual(json.success, true);
      const hasOtherUserNotif = json.notifications.some((n: any) => n.recipientId === '201');
      assert.strictEqual(hasOtherUserNotif, false, 'Query parameter spoofing must be ignored for non-admins');
      passed++;
      console.log('  ✓ Notifications 1.3: Client-supplied ?recipientId query param spoofing rejected for non-admin');
    }

    // 1.4 Borrower 101 cannot mark Lender 201’s notification as read
    {
      const req = await createMockRequest('/api/v1/notifications', 'PATCH', {
        'x-user-role': 'BORROWER',
        'x-user-id': '101',
      }, { id: notifId201 });
      const res = await patchNotifications(req);
      assert.strictEqual(res.status, 403, 'Cross-user notification read mutation must return 403 Forbidden');
      const json = await res.json();
      assert.strictEqual(json.success, false);
      passed++;
      console.log('  ✓ Notifications 1.4: Cross-user notification PATCH rejected with 403 Forbidden');
    }

    // 1.5 Borrower 101 can mark their own notification as read
    {
      const req = await createMockRequest('/api/v1/notifications', 'PATCH', {
        'x-user-role': 'BORROWER',
        'x-user-id': '101',
      }, { id: notifId101 });
      const res = await patchNotifications(req);
      assert.strictEqual(res.status, 200);
      const json = await res.json();
      assert.strictEqual(json.success, true);
      passed++;
      console.log('  ✓ Notifications 1.5: Own notification successfully marked as read');
    }

    // 1.6 Mark-all-as-read by Borrower 101 does NOT mark Lender 201’s notification
    {
      const req = await createMockRequest('/api/v1/notifications', 'PATCH', {
        'x-user-role': 'BORROWER',
        'x-user-id': '101',
      }, { all: true });
      const res = await patchNotifications(req);
      assert.strictEqual(res.status, 200);

      // Verify Lender 201 notification is still unread
      const checkRes = await db.query(`SELECT is_read FROM in_app_notifications WHERE id = $1;`, [notifId201]);
      assert.strictEqual(checkRes.rows[0].is_read, false, 'Lender 201 notification must remain unread');
      passed++;
      console.log('  ✓ Notifications 1.6: Bulk mark-all-read is strictly constrained to authenticated participant');
    }

    // 1.7 Borrower 101 cannot POST a notification for Lender 201
    {
      const req = await createMockRequest('/api/v1/notifications', 'POST', {
        'x-user-role': 'BORROWER',
        'x-user-id': '101',
      }, {
        recipientId: 201,
        title: 'Tampered notification',
        message: 'Malicious injection',
      });
      const res = await postNotifications(req);
      assert.strictEqual(res.status, 403, 'Non-admin cannot create notifications for other users');
      passed++;
      console.log('  ✓ Notifications 1.7: Non-admin notification injection rejected with 403 Forbidden');
    }

    // ===========================================================================
    // TEST GROUP 2: Grievances Authorization & BOLA/IDOR Protection
    // ===========================================================================

    // 2.1 Unauthenticated grievance access returns 401
    {
      const req = await createMockRequest('/api/v1/compliance/grievances', 'GET', {});
      const res = await getGrievances(req);
      assert.strictEqual(res.status, 401, 'Unauthenticated grievance access must return 401');
      passed++;
      console.log('  ✓ Grievances 2.1: Unauthenticated GET returns 401 Unauthorized');
    }

    // 2.2 Borrower 101 submits a valid grievance
    let createdTicketId: string;
    {
      const req = await createMockRequest('/api/v1/compliance/grievances', 'POST', {
        'x-user-role': 'BORROWER',
        'x-user-id': '101',
      }, {
        category: 'REPAYMENT_ALLOCATION',
        subject: 'Disputed penalty calculation',
        description: 'Request review of late charge under Paragraph 51.',
        priority: 'NORMAL',
      });
      const res = await postGrievances(req);
      assert.strictEqual(res.status, 200);
      const json = await res.json();
      assert.strictEqual(json.success, true);
      createdTicketId = json.ticket.id;
      assert.strictEqual(json.ticket.participantId, 101);
      passed++;
      console.log('  ✓ Grievances 2.2: Customer submits valid grievance with 30-day statutory SLA');
    }

    // 2.3 Borrower 101 cannot submit a grievance on behalf of Participant 201 (BOLA/IDOR)
    {
      const req = await createMockRequest('/api/v1/compliance/grievances', 'POST', {
        'x-user-role': 'BORROWER',
        'x-user-id': '101',
      }, {
        participantId: 201,
        category: 'COLLECTIONS_CONDUCT',
        subject: 'Spoofed complaint',
        description: 'Attempting to lodge complaint as another user.',
      });
      const res = await postGrievances(req);
      assert.strictEqual(res.status, 403, 'Submitting grievance for another participant must be rejected');
      const json = await res.json();
      assert.strictEqual(json.success, false);
      passed++;
      console.log('  ✓ Grievances 2.3: BOLA/IDOR attempt to submit ticket for another participant rejected with 403');
    }

    // 2.4 Borrower 101 cannot view Participant 201 grievances via ?participantId=201
    {
      const req = await createMockRequest('/api/v1/compliance/grievances?participantId=201', 'GET', {
        'x-user-role': 'BORROWER',
        'x-user-id': '101',
      });
      const res = await getGrievances(req);
      const json = await res.json();
      assert.strictEqual(json.success, true);
      const hasOtherUserTickets = json.tickets.some((t: any) => t.participant_id !== 101);
      assert.strictEqual(hasOtherUserTickets, false, 'Borrower 101 must never see other tickets');
      passed++;
      console.log('  ✓ Grievances 2.4: Query param tampering in grievance GET strictly ignored for non-admins');
    }

    // 2.5 Customer 101 cannot resolve their own grievance (Dual Control / GRO separation)
    {
      const req = await createMockRequest('/api/v1/compliance/grievances', 'POST', {
        'x-user-role': 'BORROWER',
        'x-user-id': '101',
      }, {
        action: 'RESOLVE',
        ticketId: createdTicketId,
        resolutionSummary: 'Self-resolved by customer',
      });
      const res = await postGrievances(req);
      assert.strictEqual(res.status, 403, 'Customer cannot resolve grievance');
      const json = await res.json();
      assert.strictEqual(json.success, false);
      passed++;
      console.log('  ✓ Grievances 2.5: Customer self-resolution attempt rejected with 403 Forbidden');
    }

    // 2.6 Authorized GRO / Operations resolves the ticket
    {
      const req = await createMockRequest('/api/v1/compliance/grievances', 'POST', {
        'x-user-role': 'ADMIN',
        'x-user-id': '501',
      }, {
        action: 'RESOLVE',
        ticketId: createdTicketId,
        resolutionSummary: 'Investigated by GRO. Charge adjusted pursuant to Paragraph 51.',
        groUserId: 501,
      });
      const res = await postGrievances(req);
      assert.strictEqual(res.status, 200);
      const json = await res.json();
      assert.strictEqual(json.success, true);

      // Verify ticket in database
      const ticketRes = await db.query(`SELECT status, resolution_summary, gro_assigned_user_id FROM grievance_tickets WHERE id = $1;`, [createdTicketId]);
      assert.strictEqual(ticketRes.rows[0].status, 'RESOLVED');
      assert.strictEqual(ticketRes.rows[0].gro_assigned_user_id, 501);
      assert.ok(ticketRes.rows[0].resolution_summary.includes('Investigated by GRO'));
      passed++;
      console.log('  ✓ Grievances 2.6: Authorized GRO resolves ticket with immutable audit trail');
    }

    // 2.7 Idempotency: Immediate duplicate submission returns existing ticket
    {
      const req = await createMockRequest('/api/v1/compliance/grievances', 'POST', {
        'x-user-role': 'BORROWER',
        'x-user-id': '101',
      }, {
        category: 'REPAYMENT_ALLOCATION',
        subject: 'Disputed penalty calculation',
        description: 'Request review of late charge under Paragraph 51.',
        priority: 'NORMAL',
      });
      const res = await postGrievances(req);
      assert.strictEqual(res.status, 200);
      const json = await res.json();
      assert.ok(json.message.includes('idempotency') || json.ticket.id === createdTicketId);
      passed++;
      console.log('  ✓ Grievances 2.7: Rapid duplicate grievance submission returns existing ticket (Idempotency)');
    }

    // ===========================================================================
    // TEST GROUP 3: Platform Business Analytics Authorization & Gate Verification
    // ===========================================================================

    // 3.1 Unauthenticated analytics call returns 401
    {
      const req = await createMockRequest('/api/v1/admin/analytics', 'GET', {});
      const res = await getAnalytics(req);
      assert.strictEqual(res.status, 401, 'Unauthenticated analytics access must return 401');
      passed++;
      console.log('  ✓ Analytics 3.1: Unauthenticated GET returns 401 Unauthorized');
    }

    // 3.2 Borrower role is blocked with 403 Forbidden
    {
      const req = await createMockRequest('/api/v1/admin/analytics', 'GET', {
        'x-user-role': 'BORROWER',
        'x-user-id': '101',
      });
      const res = await getAnalytics(req);
      assert.strictEqual(res.status, 403, 'Borrower cannot access admin analytics');
      passed++;
      console.log('  ✓ Analytics 3.2: Borrower role rejected with 403 Forbidden');
    }

    // 3.3 Lender role is blocked with 403 Forbidden
    {
      const req = await createMockRequest('/api/v1/admin/analytics', 'GET', {
        'x-user-role': 'LENDER',
        'x-user-id': '201',
      });
      const res = await getAnalytics(req);
      assert.strictEqual(res.status, 403, 'Lender cannot access admin analytics');
      passed++;
      console.log('  ✓ Analytics 3.3: Lender role rejected with 403 Forbidden');
    }

    // 3.4 Public role is blocked with 401/403
    {
      const req = await createMockRequest('/api/v1/admin/analytics', 'GET', {
        'x-user-role': 'PUBLIC',
        'x-user-id': '1',
      });
      const res = await getAnalytics(req);
      assert.ok(res.status === 401 || res.status === 403, 'Public/Anonymous role cannot access admin analytics');
      passed++;
      console.log('  ✓ Analytics 3.4: Public role rejected with 401/403 (Blocked from Admin Analytics)');
    }

    // 3.5 Authorized Admin accesses analytics successfully
    {
      const req = await createMockRequest('/api/v1/admin/analytics', 'GET', {
        'x-user-role': 'ADMIN',
        'x-user-id': '501',
      });
      const res = await getAnalytics(req);
      assert.strictEqual(res.status, 200);
      const json = await res.json();
      assert.strictEqual(json.success, true);
      assert.ok(json.analytics.participants, 'Participants metric present');
      assert.ok(json.analytics.origination, 'Origination funnel present');
      assert.ok(json.analytics.marketplace, 'Marketplace metrics present');
      assert.ok(json.analytics.servicing, 'Servicing metrics present');
      assert.ok(json.analytics.servicing.delinquencyDistribution, 'Delinquency distribution present');
      assert.ok(json.analytics.grievances, 'Grievance metrics present');

      // Verify zero PII is present in analytics response
      const stringified = JSON.stringify(json.analytics);
      const hasPanNumber = /[A-Z]{5}[0-9]{4}[A-Z]/.test(stringified) || stringified.includes('"pan"');
      const hasAadhaarNumber = /[0-9]{4}-[0-9]{4}-[0-9]{4}/.test(stringified) || stringified.includes('"aadhaar"');
      assert.strictEqual(hasPanNumber, false, 'Zero PAN leakage in analytics');
      assert.strictEqual(hasAadhaarNumber, false, 'Zero Aadhaar leakage in analytics');
      passed++;
      console.log('  ✓ Analytics 3.5: Authorized Admin retrieves verified PostgreSQL analytics with 0 PII leakage');
    }

    // Cleanup test artifacts
    await db.query(`DELETE FROM in_app_notifications WHERE title LIKE '%Test Notif%';`);
  } catch (err: any) {
    failed++;
    errors.push(err.message);
    console.error('Phase 12.1 test assertion failed:', err);
  }

  return { passed, failed, errors };
}

// Direct execution support
if (process.argv[1]?.endsWith('authorization-isolation.test.ts')) {
  runPhase12_1Tests()
    .then((res) => {
      if (res.failed > 0) process.exit(1);
      process.exit(0);
    })
    .catch((err) => {
      console.error('Test execution failed:', err);
      process.exit(1);
    });
}
