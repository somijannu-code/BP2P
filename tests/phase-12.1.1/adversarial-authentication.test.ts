// =============================================================================
// Phase 12.1.1 Adversarial Authentication & Server-Derived Identity Tests
// Validates:
//   1. Unauthenticated requests fail with 401 even when client-headers are spoofed
//   2. Client-supplied headers (x-user-role, x-user-id) cannot elevate privileges
//   3. Session-derived principal strictly enforces tenant isolation
//   4. Query parameter and request body identity tampering fails closed (BOLA/IDOR)
//   5. Legitimate Admin and GRO tokens successfully perform authorized actions
// =============================================================================

import assert from 'assert';
import { NextRequest } from 'next/server';
import { PostgresConnectionManager } from '../../src/db/client';
import { SessionManager } from '../../src/lib/auth/session';
import { GrievanceRedressalService } from '../../src/lib/compliance/grievance';
import { GET as getNotifications } from '../../src/app/api/v1/notifications/route';
import { GET as getGrievances, POST as postGrievances } from '../../src/app/api/v1/compliance/grievances/route';
import { GET as getAnalytics } from '../../src/app/api/v1/admin/analytics/route';
import { trackedTestToken } from '../helpers/tracked-session';

function createMockRequest(
  url: string,
  method: 'GET' | 'POST' | 'PATCH',
  options: {
    token?: string;
    headers?: Record<string, string>;
    cookies?: Record<string, string>;
    body?: any;
  } = {}
): NextRequest {
  const headers: Record<string, string> = {
    host: '127.0.0.1:3000',
    ...(options.headers || {}),
  };

  if (options.token) {
    headers['authorization'] = `Bearer ${options.token}`;
  }

  if (options.cookies) {
    const cookieStr = Object.entries(options.cookies)
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
    headers['cookie'] = cookieStr;
  }

  const reqInit: RequestInit = {
    method,
    headers,
  };

  if (options.body) {
    reqInit.body = JSON.stringify(options.body);
  }

  return new NextRequest(new URL(url, 'http://127.0.0.1:3000'), reqInit as any);
}

export async function runPhase12_1_1Tests(): Promise<{ passed: number; failed: number; errors: string[] }> {
  console.log('\n--- Running Phase 12.1.1 Adversarial Authentication & Server-Derived Identity Tests ---');
  let passed = 0;
  let failed = 0;
  const errors: string[] = [];
  const db = await PostgresConnectionManager.getClient();

  try {
    // Clean test records
    await db.query(`DELETE FROM in_app_notifications WHERE title LIKE '%Adversarial Test%';`);
    await db.query(`DELETE FROM grievance_tickets WHERE subject LIKE '%Adversarial Test%';`);

    // Seed test notifications for Borrower 101 and Lender 201
    const notif101 = await db.query(
      `INSERT INTO in_app_notifications (recipient_id, title, message, category, is_read, created_at)
       VALUES (101, 'Adversarial Test Borrower 101', 'Private borrower notification', 'APPLICATION', FALSE, CURRENT_TIMESTAMP)
       RETURNING id;`
    );
    const notifId101 = notif101.rows[0].id.toString();

    const notif201 = await db.query(
      `INSERT INTO in_app_notifications (recipient_id, title, message, category, is_read, created_at)
       VALUES (201, 'Adversarial Test Lender 201', 'Private lender notification', 'MARKETPLACE', FALSE, CURRENT_TIMESTAMP)
       RETURNING id;`
    );
    const notifId201 = notif201.rows[0].id.toString();

    // Seed test grievance for Borrower 101 via service
    const ticket101 = await GrievanceRedressalService.submitTicket({
      participantId: 101,
      category: 'REPAYMENT_ALLOCATION' as any,
      subject: 'Adversarial Test Grievance 101',
      description: 'Private borrower 101 grievance for testing isolation.',
      priority: 'NORMAL',
    });
    const ticketId101 = ticket101.id;

    // Seed test grievance for Borrower 102 via service
    const ticket102 = await GrievanceRedressalService.submitTicket({
      participantId: 102,
      category: 'COLLECTIONS_CONDUCT' as any,
      subject: 'Adversarial Test Grievance 102',
      description: 'Private borrower 102 grievance for testing isolation.',
      priority: 'NORMAL',
    });
    const ticketId102 = ticket102.id;

    // Create cryptographically signed session tokens
    const borrower101Token = await trackedTestToken('101', 'BORROWER');
    const lender201Token = await trackedTestToken('201', 'LENDER');
    const adminToken = await trackedTestToken('1', 'ADMIN');
    const groToken = await trackedTestToken('501', 'GRO');

    // ===========================================================================
    // TEST 1: Unauthenticated request returns 401 even when client headers are spoofed
    // ===========================================================================
    {
      const req = createMockRequest('/api/v1/admin/analytics', 'GET', {
        headers: {
          'x-user-role': 'ADMIN',
          'x-user-id': '1',
        },
      });
      const res = await getAnalytics(req);
      assert.strictEqual(res.status, 401, 'Unauthenticated request with spoofed admin headers must return 401');
      passed++;
      console.log('  ✓ Adv-Auth 1: Unauthenticated request with spoofed admin headers returns 401 Unauthorized');
    }

    // ===========================================================================
    // TEST 2: Authenticated borrower cannot become admin by setting x-user-role: admin
    // ===========================================================================
    {
      const req = createMockRequest('/api/v1/admin/analytics', 'GET', {
        token: borrower101Token,
        headers: {
          'x-user-role': 'ADMIN',
          'x-user-id': '1',
        },
      });
      const res = await getAnalytics(req);
      assert.strictEqual(res.status, 403, 'Borrower token with spoofed x-user-role: admin must be rejected with 403');
      const json = await res.json();
      assert.strictEqual(json.success, false);
      passed++;
      console.log('  ✓ Adv-Auth 2: Authenticated borrower setting x-user-role: admin is rejected with 403 Forbidden');
    }

    // ===========================================================================
    // TEST 3: Authenticated borrower cannot become another user by setting x-user-id
    // ===========================================================================
    {
      const req = createMockRequest('/api/v1/notifications', 'GET', {
        token: borrower101Token,
        headers: {
          'x-user-id': '201',
        },
      });
      const res = await getNotifications(req);
      assert.strictEqual(res.status, 200);
      const json = await res.json();
      const hasLenderNotif = json.notifications.some((n: any) => n.id === notifId201);
      assert.strictEqual(hasLenderNotif, false, 'Borrower 101 must not see Lender 201 notifications');
      const hasOwnNotif = json.notifications.some((n: any) => n.id === notifId101);
      assert.strictEqual(hasOwnNotif, true, 'Borrower 101 must see own notifications');
      passed++;
      console.log('  ✓ Adv-Auth 3: Authenticated borrower setting x-user-id: 201 is strictly constrained to own identity');
    }

    // ===========================================================================
    // TEST 4: Authenticated lender cannot access another lender's notifications
    // ===========================================================================
    {
      const req = createMockRequest('/api/v1/notifications', 'GET', {
        token: lender201Token,
        headers: {
          'x-user-id': '101',
        },
      });
      const res = await getNotifications(req);
      assert.strictEqual(res.status, 200);
      const json = await res.json();
      const hasBorrowerNotif = json.notifications.some((n: any) => n.id === notifId101);
      assert.strictEqual(hasBorrowerNotif, false, 'Lender 201 must not see Borrower 101 notifications');
      const hasOwnNotif = json.notifications.some((n: any) => n.id === notifId201);
      assert.strictEqual(hasOwnNotif, true, 'Lender 201 must see own notifications');
      passed++;
      console.log('  ✓ Adv-Auth 4: Authenticated lender cannot access another participant notifications');
    }

    // ===========================================================================
    // TEST 5: Authenticated borrower cannot access another borrower's grievances
    // ===========================================================================
    {
      const req = createMockRequest('/api/v1/compliance/grievances?participantId=102', 'GET', {
        token: borrower101Token,
        headers: {
          'x-user-id': '102',
        },
      });
      const res = await getGrievances(req);
      assert.strictEqual(res.status, 200);
      const json = await res.json();
      const hasOtherTicket = json.tickets.some((t: any) => t.id === ticketId102);
      assert.strictEqual(hasOtherTicket, false, 'Borrower 101 must not see Borrower 102 grievances');
      const hasOwnTicket = json.tickets.some((t: any) => t.id === ticketId101);
      assert.strictEqual(hasOwnTicket, true, 'Borrower 101 must see own grievance');
      passed++;
      console.log('  ✓ Adv-Auth 5: Authenticated borrower cannot access another borrower grievances');
    }

    // ===========================================================================
    // TEST 6: Customer cannot resolve a grievance by manipulating role headers
    // ===========================================================================
    {
      const req = createMockRequest('/api/v1/compliance/grievances', 'POST', {
        token: borrower101Token,
        headers: {
          'x-user-role': 'GRO',
          'x-user-id': '501',
        },
        body: {
          action: 'RESOLVE',
          ticketId: ticketId101,
          resolutionSummary: 'Unauthorized self-resolution attempt',
        },
      });
      const res = await postGrievances(req);
      assert.strictEqual(res.status, 403, 'Customer setting x-user-role: GRO must be rejected with 403');
      const json = await res.json();
      assert.strictEqual(json.success, false);
      passed++;
      console.log('  ✓ Adv-Auth 6: Customer cannot resolve grievance by manipulating role headers');
    }

    // ===========================================================================
    // TEST 7: Customer cannot access admin analytics by setting admin headers
    // ===========================================================================
    {
      const req = createMockRequest('/api/v1/admin/analytics', 'GET', {
        token: lender201Token,
        headers: {
          'x-user-role': 'ADMIN',
          'x-user-id': '1',
        },
      });
      const res = await getAnalytics(req);
      assert.strictEqual(res.status, 403, 'Lender token with spoofed admin headers must be rejected with 403');
      passed++;
      console.log('  ✓ Adv-Auth 7: Customer cannot access admin analytics by setting admin headers');
    }

    // ===========================================================================
    // TEST 8: Changing query parameters cannot change the authenticated principal
    // ===========================================================================
    {
      const req = createMockRequest('/api/v1/notifications?recipientId=201&userId=201', 'GET', {
        token: borrower101Token,
      });
      const res = await getNotifications(req);
      assert.strictEqual(res.status, 200);
      const json = await res.json();
      const hasLenderNotif = json.notifications.some((n: any) => n.id === notifId201);
      assert.strictEqual(hasLenderNotif, false, 'Tampering query params must not grant access to recipient 201');
      passed++;
      console.log('  ✓ Adv-Auth 8: Changing query parameters cannot alter authenticated principal');
    }

    // ===========================================================================
    // TEST 9: Changing request-body IDs cannot change the authenticated principal
    // ===========================================================================
    {
      const req = createMockRequest('/api/v1/compliance/grievances', 'POST', {
        token: borrower101Token,
        body: {
          action: 'SUBMIT',
          participantId: 102, // BOLA/IDOR attempt
          category: 'KYC_ONBOARDING',
          subject: 'Adversarial IDOR Test',
          description: 'Attempting to file grievance under participant 102',
        },
      });
      const res = await postGrievances(req);
      assert.strictEqual(res.status, 403, 'Submitting grievance under another customer ID must return 403');
      const json = await res.json();
      assert.strictEqual(json.success, false);
      passed++;
      console.log('  ✓ Adv-Auth 9: Changing request-body IDs is rejected with 403 BOLA/IDOR violation');
    }

    // ===========================================================================
    // TEST 10: Legitimate admin can access authorized analytics
    // ===========================================================================
    {
      const req = createMockRequest('/api/v1/admin/analytics', 'GET', {
        token: adminToken,
      });
      const res = await getAnalytics(req);
      assert.strictEqual(res.status, 200);
      const json = await res.json();
      assert.strictEqual(json.success, true);
      assert.ok(json.analytics, 'Analytics payload must be present');
      assert.ok('marketplace' in json.analytics);
      assert.ok('servicing' in json.analytics);
      assert.ok('participants' in json.analytics);
      assert.ok('origination' in json.analytics);
      assert.ok('delinquencyDistribution' in json.analytics.servicing);

      // Verify zero PII leakage
      const stringified = JSON.stringify(json.analytics);
      const panRegex = /[A-Z]{5}[0-9]{4}[A-Z]/;
      const aadharRegex = /\b[2-9]{1}[0-9]{3}\s[0-9]{4}\s[0-9]{4}\b/;
      assert.strictEqual(panRegex.test(stringified), false, 'Analytics must contain zero PAN numbers');
      assert.strictEqual(aadharRegex.test(stringified), false, 'Analytics must contain zero Aadhaar numbers');
      passed++;
      console.log('  ✓ Adv-Auth 10: Legitimate admin retrieves authorized analytics with 0 PII leakage');
    }

    // ===========================================================================
    // TEST 11: Legitimate GRO can perform authorized resolution actions
    // ===========================================================================
    {
      const req = createMockRequest('/api/v1/compliance/grievances', 'POST', {
        token: groToken,
        body: {
          action: 'RESOLVE',
          ticketId: ticketId101,
          resolutionSummary: 'Formal resolution by authorized Grievance Redressal Officer under Paragraph 51.',
        },
      });
      const res = await postGrievances(req);
      assert.strictEqual(res.status, 200);
      const json = await res.json();
      assert.strictEqual(json.success, true);

      // Verify ticket state in database
      const dbCheck = await db.query(
        `SELECT status, resolution_summary, gro_assigned_user_id FROM grievance_tickets WHERE id = $1;`,
        [ticketId101]
      );
      assert.strictEqual(dbCheck.rows[0].status, 'RESOLVED');
      assert.strictEqual(Number(dbCheck.rows[0].gro_assigned_user_id), 501);
      passed++;
      console.log('  ✓ Adv-Auth 11: Legitimate GRO executes authorized resolution with audit provenance');
    }

    // ===========================================================================
    // TEST 12: Changing selected persona in browser does not grant new server privileges
    // ===========================================================================
    {
      // A caller with a Borrower session cookie claims in client headers to be 'ADMIN'
      const req = createMockRequest('/api/v1/admin/analytics', 'GET', {
        cookies: {
          ldc_session: borrower101Token,
        },
        headers: {
          'x-user-role': 'ADMIN',
          'x-client-persona': 'ADMIN',
          'x-user-id': '1',
        },
      });
      const res = await getAnalytics(req);
      assert.strictEqual(res.status, 403, 'Cookie-authenticated borrower cannot escalate via client persona claims');
      passed++;
      console.log('  ✓ Adv-Auth 12: Changing client-side persona dropdown does not bypass server-side token validation');
    }

  } catch (err: any) {
    console.error(`  ✗ Adversarial Test Failure: ${err.message}`);
    failed++;
    errors.push(err.message);
  }

  return { passed, failed, errors };
}
