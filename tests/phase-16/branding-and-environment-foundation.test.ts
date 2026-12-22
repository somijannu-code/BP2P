// =============================================================================
// Phase 16: Bankscart Branding & Environment Foundation Automated Test Suite
// Verifies:
//   1. Brand Assets: Logos, Favicons, Dimensions and Paths
//   2. Environment & Domain Configuration: Dev vs Staging vs Production
//   3. Cookie Domain Safety (undefined in dev/test, explicit in prod)
//   4. Dual-Cookie Compatibility (bankscart_session/csrf + ldc_session/csrf)
//   5. Design Tokens & Royal Blue Palette Integrity
//   6. Elimination of Legacy "LenDenClub" Strings from User-Facing Shell Views
// =============================================================================

import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { NextResponse } from 'next/server';
import {
  getAppConfig,
  isProduction,
  isStaging,
  isDevelopment,
  isTest,
  isValidUrl,
} from '../../src/config/environment';
import { SessionManager } from '../../src/lib/auth/session';
import { CsrfProtection } from '../../src/lib/auth/csrf';

export async function runPhase16BrandingFoundationTests(): Promise<{
  passed: number;
  failed: number;
  errors: string[];
}> {
  console.log('\n=============================================================================');
  console.log(' Phase 16: Bankscart Branding & Environment Foundation Verification Suite');
  console.log('=============================================================================\n');

  let passed = 0;
  let failed = 0;
  const errors: string[] = [];

  async function test(name: string, fn: () => void | Promise<void>) {
    try {
      await fn();
      console.log(`  [PASS] ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`  [FAIL] ${name}: ${err.message}`);
      failed++;
      errors.push(`${name}: ${err.message}`);
    }
  }

  const rootDir = path.resolve(__dirname, '../../');

  // ---------------------------------------------------------------------------
  // 1. BRAND ASSET INTEGRITY
  // ---------------------------------------------------------------------------
  await test('Brand Assets: Archived legacy logo PNG & JPG preserved in docs/design/archive/old-brand/', () => {
    const pngPath = path.join(rootDir, 'docs/design/archive/old-brand/bankscart-logo.png');
    const jpgPath = path.join(rootDir, 'docs/design/archive/old-brand/bankscart-logo.jpg');
    assert(fs.existsSync(pngPath), 'docs/design/archive/old-brand/bankscart-logo.png must exist');
    assert(fs.existsSync(jpgPath), 'docs/design/archive/old-brand/bankscart-logo.jpg must exist');
    assert(fs.statSync(pngPath).size > 1000, 'bankscart-logo.png must be non-empty image file');
    assert(fs.statSync(jpgPath).size > 1000, 'bankscart-logo.jpg must be non-empty image file');
  });

  await test('Brand Assets: Archived legacy logo copies preserved in docs/design/archive/old-logos/', () => {
    const logoPng = path.join(rootDir, 'docs/design/archive/old-logos/bankscart-logo.png');
    const logoJpg = path.join(rootDir, 'docs/design/archive/old-logos/bankscart-logo.jpg');
    assert(fs.existsSync(logoPng), 'docs/design/archive/old-logos/bankscart-logo.png must exist');
    assert(fs.existsSync(logoJpg), 'docs/design/archive/old-logos/bankscart-logo.jpg must exist');
  });

  await test('Brand Assets: Favicon multi-resolution suite exists in public/ and public/favicon/', () => {
    const rootFavicon = path.join(rootDir, 'public/favicon.ico');
    const faviconIco = path.join(rootDir, 'public/favicon/favicon.ico');
    const favicon32 = path.join(rootDir, 'public/favicon/favicon-32x32.png');
    const favicon16 = path.join(rootDir, 'public/favicon/favicon-16x16.png');
    const appleTouch = path.join(rootDir, 'public/favicon/apple-touch-icon.png');

    assert(fs.existsSync(rootFavicon), 'public/favicon.ico must exist for standard browser resolution');
    assert(fs.existsSync(faviconIco), 'public/favicon/favicon.ico must exist');
    assert(fs.existsSync(favicon32), 'public/favicon/favicon-32x32.png must exist');
    assert(fs.existsSync(favicon16), 'public/favicon/favicon-16x16.png must exist');
    assert(fs.existsSync(appleTouch), 'public/favicon/apple-touch-icon.png must exist');
  });

  // ---------------------------------------------------------------------------
  // 2. CENTRALIZED ENVIRONMENT CONFIGURATION
  // ---------------------------------------------------------------------------
  await test('Environment Config: Default development profile resolution', () => {
    const config = getAppConfig({ NODE_ENV: 'development' });
    assert.strictEqual(config.appEnv, 'development');
    assert.strictEqual(config.isDevelopment, true);
    assert.strictEqual(config.isProduction, false);
    assert.strictEqual(config.mainDomain, 'localhost:3000');
    assert.strictEqual(config.appDomain, 'localhost:3000');
    assert.strictEqual(config.appBaseUrl, 'http://localhost:3000');
    assert.strictEqual(config.apiBaseUrl, 'http://localhost:3000/api');
    assert.strictEqual(config.cookieDomain, undefined, 'Cookie domain MUST be undefined in development');
    assert.strictEqual(config.sessionCookieName, 'bankscart_session');
    assert.strictEqual(config.csrfCookieName, 'bankscart_csrf');
    assert.strictEqual(config.legacySessionCookieName, 'ldc_session');
    assert.strictEqual(config.legacyCsrfCookieName, 'ldc_csrf');
  });

  await test('Environment Config: Production profile resolution with Bankscart domains', () => {
    const config = getAppConfig({
      NODE_ENV: 'production',
      APP_ENV: 'production',
    });
    assert.strictEqual(config.appEnv, 'production');
    assert.strictEqual(config.isProduction, true);
    assert.strictEqual(config.isDevelopment, false);
    assert.strictEqual(config.mainDomain, 'www.bankscart.com');
    assert.strictEqual(config.appDomain, 'app.bankscart.com');
    assert.strictEqual(config.appBaseUrl, 'https://app.bankscart.com');
    assert.strictEqual(config.apiBaseUrl, 'https://app.bankscart.com/api');
    assert.strictEqual(config.cookieDomain, '.bankscart.com');
    assert(config.corsAllowedOrigins.includes('https://www.bankscart.com'));
    assert(config.corsAllowedOrigins.includes('https://app.bankscart.com'));
  });

  await test('Environment Config: Staging profile resolution with Bankscart domains', () => {
    const config = getAppConfig({
      NODE_ENV: 'production',
      APP_ENV: 'staging',
      STAGING_BASE_URL: 'https://app-staging.bankscart.com',
    });
    assert.strictEqual(config.appEnv, 'staging');
    assert.strictEqual(config.isStaging, true);
    assert.strictEqual(config.isProduction, false);
    assert.strictEqual(config.mainDomain, 'staging.bankscart.com');
    assert.strictEqual(config.appDomain, 'app-staging.bankscart.com');
    assert.strictEqual(config.appBaseUrl, 'https://app-staging.bankscart.com');
  });

  await test('Environment Config: URL validation logic fail-closed tests', () => {
    assert.strictEqual(isValidUrl('https://app.bankscart.com'), true);
    assert.strictEqual(isValidUrl('http://localhost:3000'), true);
    assert.strictEqual(isValidUrl('javascript:alert(1)'), false);
    assert.strictEqual(isValidUrl('data:text/html,bad'), false);
    assert.strictEqual(isValidUrl('not-a-url'), false);
    assert.strictEqual(isValidUrl(''), false);
  });

  await test('Environment Config: Helper boolean functions match active profile', () => {
    assert.strictEqual(isProduction({ APP_ENV: 'production' }), true);
    assert.strictEqual(isProduction({ APP_ENV: 'development' }), false);
    assert.strictEqual(isDevelopment({ APP_ENV: 'development' }), true);
    assert.strictEqual(isStaging({ APP_ENV: 'staging' }), true);
    assert.strictEqual(isTest({ APP_ENV: 'test' }), true);
  });

  // ---------------------------------------------------------------------------
  // 3. DUAL-COOKIE SESSION & CSRF BACKWARD COMPATIBILITY
  // ---------------------------------------------------------------------------
  await test('SessionManager: setSessionCookies attaches both bankscart and legacy cookies', () => {
    const res = NextResponse.json({ ok: true });
    SessionManager.setSessionCookies(res, 'test_session_token_123', 'test_csrf_token_456', 3600);

    const bankscartSession = res.cookies.get('bankscart_session');
    const legacySession = res.cookies.get('ldc_session');
    const bankscartCsrf = res.cookies.get('bankscart_csrf');
    const legacyCsrf = res.cookies.get('ldc_csrf');

    assert(bankscartSession, 'bankscart_session cookie must be set');
    assert.strictEqual(bankscartSession.value, 'test_session_token_123');
    assert.strictEqual(bankscartSession.httpOnly, true);

    assert(legacySession, 'ldc_session cookie must be set for backward compatibility');
    assert.strictEqual(legacySession.value, 'test_session_token_123');
    assert.strictEqual(legacySession.httpOnly, true);

    assert(bankscartCsrf, 'bankscart_csrf cookie must be set');
    assert.strictEqual(bankscartCsrf.value, 'test_csrf_token_456');
    assert.strictEqual(bankscartCsrf.httpOnly, false);

    assert(legacyCsrf, 'ldc_csrf cookie must be set');
    assert.strictEqual(legacyCsrf.value, 'test_csrf_token_456');
    assert.strictEqual(legacyCsrf.httpOnly, false);
  });

  await test('SessionManager: parseSessionFromRequest accepts bankscart_session cookie', () => {
    const validToken = SessionManager.createSessionToken(
      'usr_lender_123',
      'LENDER',
      3600
    );

    const mockReq = {
      cookies: {
        get: (name: string) => (name === 'bankscart_session' ? { value: validToken } : undefined),
      },
      headers: new Headers(),
    } as any;

    const auth = SessionManager.parseSessionFromRequest(mockReq);
    assert.strictEqual(auth.valid, true);
    assert.strictEqual(auth.payload?.userId, 'usr_lender_123');
    assert.strictEqual(auth.authTransport, 'cookie');
  });

  await test('SessionManager: parseSessionFromRequest falls back to legacy ldc_session cookie', () => {
    const validToken = SessionManager.createSessionToken(
      'usr_borrower_456',
      'BORROWER',
      3600
    );

    const mockReq = {
      cookies: {
        get: (name: string) => (name === 'ldc_session' ? { value: validToken } : undefined),
      },
      headers: new Headers(),
    } as any;

    const auth = SessionManager.parseSessionFromRequest(mockReq);
    assert.strictEqual(auth.valid, true);
    assert.strictEqual(auth.payload?.userId, 'usr_borrower_456');
    assert.strictEqual(auth.authTransport, 'cookie');
  });

  await test('SessionManager: parseSessionFromRequest strictly prioritizes bankscart_session over conflicting ldc_session', () => {
    const tokenPrimary = SessionManager.createSessionToken(
      'usr_lender_primary',
      'LENDER',
      3600
    );
    const tokenLegacy = SessionManager.createSessionToken(
      'usr_borrower_legacy',
      'BORROWER',
      3600
    );

    const mockReq = {
      cookies: {
        get: (name: string) => {
          if (name === 'bankscart_session') return { value: tokenPrimary };
          if (name === 'ldc_session') return { value: tokenLegacy };
          return undefined;
        },
      },
      headers: new Headers(),
    } as any;

    const auth = SessionManager.parseSessionFromRequest(mockReq);
    assert.strictEqual(auth.valid, true);
    assert.strictEqual(auth.payload?.userId, 'usr_lender_primary', 'Must resolve primary bankscart_session, never legacy');
    assert.strictEqual(auth.payload?.role, 'LENDER');
  });

  await test('Business Identity: getAppConfig defaults to neutral unverified placeholders', () => {
    const config = getAppConfig({ NODE_ENV: 'development' });
    assert(!config.branding.operationsAddress.includes('Bandra-Kurla Complex'), 'Must not contain fabricated address');
    assert(!config.branding.legalEntityName.includes('Bankscart Technologies Pvt. Ltd.'), 'Must not contain fabricated entity name');
    assert(config.branding.operationsAddress.includes('Pending'), 'Must indicate pending formal registration');
    assert(config.branding.legalEntityName.includes('Pending'), 'Must indicate pending registration');
  });

  await test('Regulatory Claims: layout.tsx description uses factual neutral architecture wording', () => {
    const layoutPath = path.join(rootDir, 'src/app/layout.tsx');
    const content = fs.readFileSync(layoutPath, 'utf-8');
    assert(!content.includes('facilitating transparent Peer-to-Peer lending under RBI'), 'Must not claim active lending facilitation');
    assert(content.includes('architecture designed for transparent Model A'), 'Must state software architecture design');
  });

  await test('CsrfProtection: accepts both bankscart_csrf and ldc_csrf cookies', () => {
    const csrfToken = 'valid_csrf_token_secret_xyz_12345';

    // 1. With bankscart_csrf
    const reqWithBankscart = {
      method: 'POST',
      cookies: {
        get: (name: string) => (name === 'bankscart_csrf' ? { value: csrfToken } : undefined),
      },
      headers: new Headers({
        'x-csrf-token': csrfToken,
        origin: 'http://localhost:3000',
        host: 'localhost:3000',
      }),
    } as any;
    const resBankscart = CsrfProtection.verifyRequest(reqWithBankscart, { authTransport: 'cookie' });
    assert.strictEqual(resBankscart.valid, true);

    // 2. With legacy ldc_csrf
    const reqWithLegacy = {
      method: 'POST',
      cookies: {
        get: (name: string) => (name === 'ldc_csrf' ? { value: csrfToken } : undefined),
      },
      headers: new Headers({
        'x-csrf-token': csrfToken,
        origin: 'http://localhost:3000',
        host: 'localhost:3000',
      }),
    } as any;
    const resLegacy = CsrfProtection.verifyRequest(reqWithLegacy, { authTransport: 'cookie' });
    assert.strictEqual(resLegacy.valid, true);
  });

  // ---------------------------------------------------------------------------
  // 4. DESIGN TOKENS & TAILWIND BLUE PALETTE
  // ---------------------------------------------------------------------------
  await test('Design Tokens: Tailwind config defines Bankscart Royal Blue palette', () => {
    const tailwindConfigPath = path.join(rootDir, 'tailwind.config.js');
    const content = fs.readFileSync(tailwindConfigPath, 'utf-8');
    assert(content.includes('#0b6380'), 'tailwind.config.js must define #0b6380 as primary brand 600');
    assert(content.includes('#0a7380'), 'tailwind.config.js must define #0a7380 as brand 500');
    assert(content.includes('Bankscart blue-teal'), 'tailwind.config.js must label the Bankscart brand colour');
    // Phase 66: one action colour — indigo/violet/purple are mapped onto the brand scale.
    assert(/indigo:\s*brand/.test(content), 'indigo must map to the Bankscart brand scale (one identity)');
  });

  await test('Design Tokens: globals.css uses Bankscart blue-teal for keyboard focus and loads the brand typeface', () => {
    const globalsCssPath = path.join(rootDir, 'src/app/globals.css');
    const content = fs.readFileSync(globalsCssPath, 'utf-8');
    assert(/focus-visible[\s\S]*outline: 2px solid #0b6380/.test(content), 'globals.css must draw focus rings in Bankscart blue-teal #0b6380');
    assert(content.includes('@fontsource-variable/anek-latin'), 'globals.css must load the self-hosted Anek Latin typeface');
  });

  // ---------------------------------------------------------------------------
  // 5. USER-FACING SHELL VIEWS ELIMINATION OF LEGACY BRANDING
  // ---------------------------------------------------------------------------
  await test('Shell Views: src/app/layout.tsx metadata contains Bankscart branding', () => {
    const layoutPath = path.join(rootDir, 'src/app/layout.tsx');
    const content = fs.readFileSync(layoutPath, 'utf-8');
    assert(content.includes('Bankscart | Transparent P2P Lending Marketplace'), 'Title metadata must be Bankscart');
    assert(content.includes('/favicon/favicon-32x32.png'), 'Icons must reference favicon suite');
    assert(content.includes('bankscart-theme'), 'Theme storage check must look for bankscart-theme');
  });

  await test('Shell Views: Header.tsx and Footer.tsx render Bankscart branding without legacy names', () => {
    const headerPath = path.join(rootDir, 'src/components/layout/Header.tsx');
    const footerPath = path.join(rootDir, 'src/components/layout/Footer.tsx');
    const headerContent = fs.readFileSync(headerPath, 'utf-8');
    const footerContent = fs.readFileSync(footerPath, 'utf-8');

    assert(!headerContent.includes('LenDen<span'), 'Header must not contain LenDen brand mark');
    assert(!footerContent.includes('LenDenClub Institutional'), 'Footer must not contain LenDenClub title');
    assert(footerContent.includes('Bankscart P2P Lending Platform'), 'Footer must contain Bankscart P2P Lending Platform');
    assert(footerContent.includes('GRIEVANCE_EMAIL'), 'Footer must reference configurable GRIEVANCE_EMAIL');
    assert(!footerContent.includes('Bandra-Kurla Complex'), 'Footer must not contain fabricated address');
    assert(!footerContent.includes('Bankscart Technologies Pvt. Ltd.'), 'Footer must not contain unverified entity name');
  });

  await test('Shell Views: PublicLandingView.tsx contains Bankscart and Model A Enforced', () => {
    const publicPath = path.join(rootDir, 'src/components/public/PublicLandingView.tsx');
    const content = fs.readFileSync(publicPath, 'utf-8');
    assert(content.includes('Bankscart provides transparent digital lending'), 'Landing hero must state Bankscart');
    // Phase 66 / factual-only update: single Bankscart column, no auto-invest or claims about other platforms.
    assert(content.includes('On Bankscart'), 'Factual rules table must have an On Bankscart column');
    assert(content.includes('no auto-invest'), 'Model A section must state there is no auto-invest');
    assert(!content.includes('Often sold like a fixed deposit'), 'Must not make claims about other platforms');
    assert(!content.includes('Concentration is hidden inside the pool'), 'Must not make claims about other platforms');
    assert(!content.includes('LenDenClub (Model A Enforced)'), 'Must not header LenDenClub in comparison table');
  });

  await test('Shell Views: Navbar.tsx and LenderOnboardingWizard.tsx updated with Bankscart', () => {
    const navbarPath = path.join(rootDir, 'src/components/Navbar.tsx');
    const wizardPath = path.join(rootDir, 'src/components/onboarding/LenderOnboardingWizard.tsx');
    // Phase 62: the prototype Navbar was removed; if it ever returns it must not carry legacy branding.
    const navbarContent = fs.existsSync(navbarPath) ? fs.readFileSync(navbarPath, 'utf-8') : '';
    const wizardContent = fs.readFileSync(wizardPath, 'utf-8');

    assert(!navbarContent.includes('LenDen<span'), 'Navbar must not contain legacy LenDen span');
    assert(wizardContent.includes('Planned Investment on Bankscart (₹)'), 'Wizard must refer to Bankscart');
  });

  console.log(`\nPhase 16 Test Suite Completed: ${passed} passed, ${failed} failed.\n`);
  return { passed, failed, errors };
}

// Direct invocation support
if (require.main === module) {
  runPhase16BrandingFoundationTests()
    .then(({ failed }) => {
      process.exit(failed > 0 ? 1 : 0);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
