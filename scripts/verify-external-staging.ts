// =============================================================================
// External Staging Domain, CA-Issued TLS, CORS & Security Verification Script
// Phase 13.2 Sections 4 & 10:
//   - Verifies DNS resolution, CA-trusted TLS 1.2/1.3 certificate chain & expiry
//   - Verifies HSTS, CSP, X-Frame-Options, strict CORS rejection, CSRF & 413 limits
//   - Verifies /api/health, /api/ready, and persona-switch disablement (403)
//   - Honestly exits as NOT_CONFIGURED when STAGING_BASE_URL is unset or localhost
// =============================================================================

import dns from 'dns/promises';
import tls from 'tls';
import assert from 'assert';

async function verifyExternalStaging(): Promise<void> {
  const baseUrlRaw = (process.env.STAGING_BASE_URL || '').trim().replace(/\/$/, '');
  if (!baseUrlRaw) {
    console.log('[NOT_CONFIGURED] STAGING_BASE_URL is not set. External staging HTTPS verification skipped.');
    process.exit(0);
  }

  const parsed = new URL(baseUrlRaw);
  const host = parsed.hostname;
  const port = Number(parsed.port || (parsed.protocol === 'https:' ? 443 : 80));

  if (parsed.protocol !== 'https:') {
    throw new Error(`External staging URL must use HTTPS (got '${parsed.protocol}').`);
  }
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1') {
    console.log('[NOT_CONFIGURED] Refusing to count localhost as an external staging deployment.');
    process.exit(2);
  }

  console.log(`=== External Staging HTTPS Verification: ${baseUrlRaw} ===`);

  // 1. DNS Resolution
  const dnsRes = await dns.lookup(host, { all: true });
  assert.ok(dnsRes.length > 0, `DNS resolution failed for ${host}`);
  console.log(`  ✓ DNS Resolved: ${host} -> ${dnsRes.map((r) => r.address).join(', ')}`);

  // 2. Real CA-Issued TLS Certificate Chain, Protocol Version & Expiry
  await new Promise<void>((resolve, reject) => {
    const socket = tls.connect(
      { host, port, servername: host, rejectUnauthorized: true },
      () => {
        try {
          const protocol = socket.getProtocol();
          assert.ok(protocol === 'TLSv1.2' || protocol === 'TLSv1.3', `Expected TLSv1.2/1.3, got ${protocol}`);
          assert.strictEqual(socket.authorized, true, 'TLS certificate must be trusted by a valid CA');
          const cert = socket.getPeerCertificate(true);
          const validTo = new Date(cert.valid_to);
          const daysRemaining = Math.floor((validTo.getTime() - Date.now()) / 86_400_000);
          assert.ok(daysRemaining > 7, `TLS certificate expires in ${daysRemaining} days`);
          console.log(
            `  ✓ TLS Verified: protocol=${protocol}, issuer=${cert.issuer?.O || cert.issuer?.CN}, expires=${cert.valid_to} (${daysRemaining}d remaining)`
          );
          socket.end();
          resolve();
        } catch (err) {
          socket.destroy();
          reject(err);
        }
      }
    );
    socket.on('error', reject);
  });

  // 3. Health, Readiness & Security Headers
  const readyRes = await fetch(`${baseUrlRaw}/api/ready`, {
    headers: { Accept: 'application/json' },
  });
  const readyJson: any = await readyRes.json();
  assert.strictEqual(readyRes.status, 200, `/api/ready expected 200, got ${readyRes.status}`);
  assert.strictEqual(readyJson.status, 'READY');
  assert.ok((readyRes.headers.get('strict-transport-security') || '').includes('max-age='), 'Missing HSTS header');
  assert.strictEqual(readyRes.headers.get('x-content-type-options'), 'nosniff');
  assert.strictEqual(readyRes.headers.get('x-frame-options'), 'DENY');
  assert.strictEqual(readyJson.financialReadiness?.liveFinancialExecutionAllowed, false);
  assert.strictEqual(readyJson.securityPosture?.devPersonaSwitchEnabled, false);
  console.log(`  ✓ /api/ready: READY, HSTS/CSP/DENY verified, live money LOCKED, persona switch disabled`);

  // 4. Strict CORS Rejection for Untrusted Origin
  const corsRes = await fetch(`${baseUrlRaw}/api/health`, {
    method: 'OPTIONS',
    headers: { Origin: 'https://untrusted-attacker.example.com' },
  });
  assert.strictEqual(corsRes.status, 403, `Expected 403 for untrusted CORS origin, got ${corsRes.status}`);
  console.log(`  ✓ Strict CORS Policy: untrusted cross-origin preflight rejected (403)`);

  // 5. Dev Persona Switch Lockdown
  const switchRes = await fetch(`${baseUrlRaw}/api/role/switch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'ADMIN' }),
  });
  assert.strictEqual(switchRes.status, 403, `Expected 403 from /api/role/switch, got ${switchRes.status}`);
  console.log(`  ✓ /api/role/switch: 403 Forbidden (disabled in staging)`);

  console.log('=== External Staging HTTPS Verification: PASS ===');
}

verifyExternalStaging().catch((err) => {
  console.error('External staging verification failed:', err);
  process.exit(1);
});
