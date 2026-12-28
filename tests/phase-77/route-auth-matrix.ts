// =============================================================================
// Phase 77: route authorisation matrix — static analysis of every src/app/api/**/route.ts.
// For each exported HTTP method it records how the request is authenticated, which roles may
// call it, how CSRF is covered, whether customer [id] routes check ownership, whether public
// pre-session endpoints are rate limited, and whether 5xx responses can leak internal text.
// Used by tests/phase-77/route-auth-matrix.test.ts and scripts/security/route-auth-matrix.ts
// (which writes docs/security/ROUTE_AUTH_MATRIX.md). Reviewed exceptions live in the
// allowlists below, each with its reason; anything new must either use the standard helpers
// or be added here deliberately.
// =============================================================================

import * as fs from 'fs';
import * as path from 'path';

export const ROOT = path.resolve(__dirname, '..', '..');
const API_DIR = path.join(ROOT, 'src', 'app', 'api');

export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';
const MUTATING = new Set<Method>(['POST', 'PUT', 'PATCH', 'DELETE']);

// ---- Reviewed allowlists ---------------------------------------------------------------------

/** Endpoints that are deliberately reachable without a session. Key: "<METHOD> <route>". */
export const PUBLIC_ENDPOINTS: Record<string, string> = {
  'GET health': 'Liveness probe; returns no data.',
  'GET ready': 'Readiness probe for the load balancer; returns dependency status only, no data.',
  'POST v1/auth/login': 'Sign-in. Brute force limited per IP + email (StagingAuthService.login, Redis + in-memory).',
  'POST v1/auth/recovery': 'Password recovery request/complete. Token only travels by email; throttled per IP and per email.',
  'POST v1/auth/staff-setup': 'Staff set-up link (Phase 92): the 256-bit single-use token in the body is the proof; throttled per IP, and ten wrong tries cancel the link.',
  'GET v1/auth/oidc/login': 'Starts staff SSO; state + PKCE stored server-side.',
  'GET v1/auth/oidc/callback': 'Staff SSO callback; validates state, PKCE and the ID token signature (JWKS).',
  'GET v1/auth/session': 'Session introspection: verifies the presented token against auth_sessions itself.',
  'POST v1/onboarding/register': 'Customer sign-up; throttled per IP.',
  'POST v1/onboarding/verify-email': 'Single-use email token; throttled per IP.',
  'GET v1/onboarding/consents': 'Consent purpose texts shown before sign-up; no personal data.',
  'POST v1/client-errors': 'A crashed page reports itself; keeps no message, stores nothing, throttled per address.',
  'GET v1/public/company': 'RBI-required public company and complaint officer details; approved values only.',
  'GET v1/public/portfolio-performance': 'RBI-required public portfolio disclosure; aggregate figures only.',
  'POST v1/webhooks/deepvue/workflow-run': 'Deepvue sends no signature: only a known run id is taken from the body and the run is re-read from Deepvue with our credentials; throttled per IP.',
  'GET v1/marketplace/listings': 'OPEN: listing discovery is readable without sign-in (zero-PII fields only). Owner decision needed on whether to require a signed-in lender.',
  'GET v1/marketplace/listings/[id]': 'OPEN: listing detail is readable without sign-in for ACTIVE/FUNDING listings (zero-PII). Same owner decision as the list.',
};

/** Mutating endpoints the middleware exempts from the cookie CSRF check, with the reason. */
export const CSRF_EXEMPTIONS: Record<string, string> = {
  '/api/v1/auth/login': 'Pre-session: no session cookie exists yet.',
  '/api/v1/auth/register': 'Pre-session; retired stub that always refuses.',
  '/api/v1/auth/recovery': 'Pre-session; the recovery token is the proof.',
  '/api/v1/auth/oidc/login': 'Pre-session SSO start (GET in practice).',
  '/api/v1/auth/oidc/callback': 'SSO redirect from the identity provider; state + PKCE protect it.',
  '/api/v1/notifications/webhook': 'Server-to-server callback; HMAC signature verified.',
  '/api/v1/onboarding/register': 'Pre-session sign-up.',
  '/api/v1/onboarding/verify-email': 'Link from an email; the single-use token is the proof.',
  '/api/v1/onboarding/resend-verification': 'Pre-session resend by email address; rate limited (3 per 15 minutes per email or user).',
  '/api/role/switch': 'Retired persona switch; always refuses.',
};

/** Methods with authentication whose role/ownership rule is enforced below the route (verified by reading the code). */
export const SERVICE_ENFORCED: Record<string, string> = {
  'GET v1/admin/me': 'Returns the caller’s own staff permissions; non-staff get an empty permission set.',
  'POST v1/auth/logout': 'Ends the caller’s own session.',
  'POST v1/auth/oidc/logout': 'Ends the caller’s own SSO session.',
  'POST v1/auth/session': 'Refreshes the caller’s own session.',
  'POST v1/internal/cron/run': 'Scheduler endpoint: x-cron-secret compared with timingSafeEqual; refuses when CRON_SECRET is unset or short.',
  'POST v1/loan-requests': 'Borrower creation: eligibility requires role BORROWER (BorrowerLoanRequestService eligibility).',
  'PATCH v1/loan-requests/[id]': 'Ownership: getLoanRequestById checks auth_user_id for non-staff.',
  'POST v1/loan-requests/[id]/submit': 'Ownership: getLoanRequestById checks auth_user_id for non-staff.',
  'POST v1/loan-requests/[id]/withdraw': 'Ownership: getLoanRequestById checks auth_user_id for non-staff.',
  'POST v1/loan-requests/[id]/resubmit': 'Ownership: getLoanRequestById checks auth_user_id for non-staff.',
  'POST v1/loan-requests/[id]/respond-info': 'Ownership: getLoanRequestById checks auth_user_id for non-staff.',
  'POST v1/marketplace/listings/[id]/withdraw': 'MarketplaceService.withdrawListingById refuses a borrower who does not own the listing; staff checked there.',
  'POST v1/onboarding/profile': 'Updates the caller’s own profile.',
  'GET v1/onboarding/progress': 'Reads the caller’s own onboarding progress.',
  'POST v1/onboarding/progress': 'Updates the caller’s own onboarding progress.',
  'POST v1/onboarding/resend-verification': 'Resends to the caller’s own email; rate limited.',
  'GET v1/onboarding/verification/bank': 'Caller’s own bank verification.',
  'POST v1/onboarding/verification/bank': 'Caller’s own bank verification; retry limit (429).',
  'POST v1/onboarding/verification/ckyc': 'Caller’s own CKYC search.',
  'POST v1/onboarding/verification/consent': 'Caller’s own verification consent.',
  'DELETE v1/onboarding/verification/consent': 'Caller’s own verification consent.',
  'GET v1/onboarding/verification/overview': 'Caller’s own verification overview.',
  'GET v1/onboarding/verification/pan': 'Caller’s own PAN check.',
  'POST v1/onboarding/verification/pan': 'Caller’s own PAN check; retry limit (429).',
  'POST v1/onboarding/verification/retry': 'Caller’s own verification retry; IDOR check + retry limit.',
  'PATCH v1/servicing/evidence/[uuid]': 'ServicingEvidenceStorage.setLegalHold allows ADMIN / COMPLIANCE / OPERATIONS_CHECKER only.',
  'POST v1/underwriting/applications': 'Borrower creates their own underwriting application (auth user id from the session).',
};

/** Pre-session or verification endpoints that must be rate limited, and how. */
export const RATE_LIMITED: Record<string, RegExp> = {
  'POST v1/client-errors': /throttle\(req, THROTTLE_RULES\.screenProblem\)/,
  'POST v1/auth/login': /authService\.login\(/, // limiter inside StagingAuthService.login
  'POST v1/auth/recovery': /throttle\(req, THROTTLE_RULES\.recoveryPerIp\)/,
  'POST v1/auth/staff-setup': /throttle\(req, THROTTLE_RULES\.staffSetup\)/,
  'POST v1/onboarding/register': /throttle\(req, THROTTLE_RULES\.signup\)/,
  'POST v1/onboarding/verify-email': /throttle\(req, THROTTLE_RULES\.verifyEmail\)/,
  'POST v1/onboarding/resend-verification': /checkAndRecordRateLimit\(/,
  'POST v1/webhooks/deepvue/workflow-run': /throttle\(req, THROTTLE_RULES\.providerWebhook\)/,
  'POST v1/onboarding/verification/pan': /429/,
  'POST v1/onboarding/verification/bank': /429/,
  'POST v1/onboarding/verification/retry': /429/,
};

/** Findings reviewed and deliberately left for an owner decision. Shown in the matrix doc. */
export const OPEN_ITEMS: string[] = [
  'Marketplace list and detail (GET v1/marketplace/listings, GET v1/marketplace/listings/[id]) are readable without sign-in. They expose zero-PII fields only, and every page that uses them is behind sign-in. Recommendation: require a signed-in LENDER or staff session; left open because it is a product decision.',
  'Deepvue workflow webhook has no signature (Deepvue does not document one). Mitigated by never trusting the body, re-reading state from Deepvue and per-IP throttling. Ask Deepvue for a signed webhook or a shared secret.',
];

// ---- Analysis --------------------------------------------------------------------------------

export interface MethodRow {
  route: string; // e.g. v1/lender/commitments/[id]
  method: Method;
  area: 'STAFF' | 'CUSTOMER' | 'SHARED';
  auth: 'PUBLIC' | 'SESSION' | 'STUB_DENIED' | 'SECRET' | 'SIGNATURE' | 'MISSING';
  roles: string; // human summary
  roleCheck: 'ROUTE' | 'SERVICE' | 'NONE' | 'N/A';
  csrf: 'MIDDLEWARE' | 'MIDDLEWARE+ROUTE' | 'EXEMPT' | 'N/A';
  ownership: 'CHECKED' | 'STAFF_ONLY' | 'SERVICE' | 'N/A' | 'MISSING';
  rateLimit: 'YES' | 'N/A' | 'MISSING';
  notes: string;
}

const METHOD_RE = /export\s+(?:async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s*\(|export\s+const\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s*=/g;
const FUNC_RE = /(?:^|\n)(?:export\s+)?(?:async\s+)?function\s+(\w+)\s*\(|(?:^|\n)(?:export\s+)?const\s+(\w+)\s*=\s*(?:async\s*)?\(/g;
export const AUTH_RE = /extractAuthVerified|AdminRbacService\.authorize|LenderAuthHelper\.resolveLender|BorrowerAuthHelper\.resolveBorrower|customerContext\(/;
const ROLE_RE = /requireExactRole\(|RBACGuard\.requireRole\(|AdminRbacService\.authorize\(|LenderAuthHelper\.resolveLender|BorrowerAuthHelper\.resolveBorrower|customerContext\(|auth\.role\s*[!=]==|\.role\s*!==|auth\.is(Operations|Lender|Borrower|Checker|Maker|Compliance|Collections)\b|assertParticipantAuthority|requireLenderParticipantId|requireBorrowerParticipantId|assertLenderInvestmentAuthority|requireBorrowerOwnership|requireLenderOwnership|hasPermission\(|isPrivilegedStaffRole\(|includes\(auth\.role|STAFF_ROLES|ROLES\.has\(/;
const OWNERSHIP_RE = /auth_user_id|requireBorrowerOwnership|requireLenderOwnership|assertParticipantAuthority|participant_id|requireLenderParticipantId|requireBorrowerParticipantId|resolveLender|resolveBorrower|customerContext\(|lenderId|borrowerId|authUserId[,)]|resolveActorUserId\(/;
const STAFF_ONLY_RE = /AdminRbacService\.authorize\(|requireExactRole\(auth,\s*\[\s*'(ADMIN|OPERATIONS|OPERATIONS_MAKER|OPERATIONS_CHECKER|COMPLIANCE|FINANCE_OPERATOR|UNDERWRITER|SYSTEM|GRO|COLLECTIONS)'(\s*,\s*'(ADMIN|OPERATIONS|OPERATIONS_MAKER|OPERATIONS_CHECKER|COMPLIANCE|FINANCE_OPERATOR|UNDERWRITER|SYSTEM|GRO|COLLECTIONS)')*\s*\]|requireExactRole\(auth,\s*[A-Z_]*STAFF[A-Z_]*\)/;
const RAW_5XX_RE = /NextResponse\.json\(([^;]{0,400}?)status:\s*5\d\d\b/g;

function strip(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

function chunks(src: string): Map<string, string> {
  const marks: Array<{ at: number; name: string }> = [];
  for (const m of src.matchAll(FUNC_RE)) marks.push({ at: m.index ?? 0, name: m[1] || m[2] });
  const out = new Map<string, string>();
  marks.forEach((mk, i) => out.set(mk.name, src.slice(mk.at, i + 1 < marks.length ? marks[i + 1].at : src.length)));
  return out;
}

/** The method's own body plus the local helper functions it calls (three levels). */
function expandedBody(all: Map<string, string>, method: string): string {
  let text = all.get(method) || '';
  const seen = new Set([method]);
  let frontier = [method];
  for (let depth = 0; depth < 3; depth++) {
    const next: string[] = [];
    for (const f of frontier) {
      for (const [name, body] of all) {
        if (!seen.has(name) && new RegExp(`\\b${name}\\s*\\(`).test(all.get(f) || '')) {
          seen.add(name);
          next.push(name);
          text += body;
        }
      }
    }
    frontier = next;
  }
  return text;
}

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name === 'route.ts') out.push(p);
  }
  return out;
}

export function routeFiles(): string[] {
  return walk(API_DIR).sort();
}

export function routeName(file: string): string {
  return path.relative(API_DIR, path.dirname(file)).split(path.sep).join('/');
}

export function middlewareCsrfExemptions(): string[] {
  const src = fs.readFileSync(path.join(ROOT, 'src', 'middleware.ts'), 'utf8');
  const block = /const CSRF_EXEMPT_PATHS = new Set\(\[([\s\S]*?)\]\)/.exec(src)?.[1] || '';
  return [...block.matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

function areaOf(route: string): MethodRow['area'] {
  if (/^(v1\/)?(admin|operations|compliance|finance|internal|servicing|loan-formation|underwriting\/evaluate)(\/|$)/.test(route)) return 'STAFF';
  if (/^(v1\/)?(borrower|lender|loan-requests|onboarding|me|agreements|marketplace)(\/|$)/.test(route)) return 'CUSTOMER';
  return 'SHARED';
}

function isStub(body: string): boolean {
  if (/decommissionedLegacyRouteResponse/.test(body)) return true;
  // A handler that reads nothing but (at most) its own body and only ever answers 403/405/410 is a refusal stub.
  const awaitsOtherThanBody = /\bawait\b(?!\s*(req|request)\.json\(\))/.test(body);
  return !awaitsOtherThanBody && /status:\s*(403|405|410)/.test(body) && !/status:\s*(200|201|202)\b/.test(body);
}

function rolesSummary(body: string): string {
  const lists = [...body.matchAll(/requireExactRole\(auth,\s*\[([^\]]*)\]/g)].map((m) => m[1].replace(/['\s]/g, ''));
  const perms = [
    ...body.matchAll(/AdminRbacService\.authorize\(\s*\w+\s*,\s*'([A-Z_]+)'/g),
    ...body.matchAll(/hasPermission\(\s*auth\s*,\s*'([A-Z_]+)'/g),
  ].map((m) => `perm:${m[1]}`);
  const misc = [
    /isPrivilegedStaffRole\(/.test(body) ? 'privileged staff' : '',
    /ROLES_FOR\[/.test(body) ? 'per-job role list' : '',
  ].filter(Boolean);
  const flags = [...new Set([...body.matchAll(/auth\.(isOperations|isLender|isBorrower|isChecker|isMaker|isCompliance|isCollections)\b/g)].map((m) => m[1]))];
  const eq = [...new Set([...body.matchAll(/auth\.role\s*[!=]==\s*'([A-Z_]+)'/g)].map((m) => m[1]))];
  const helpers = [
    /resolveLender|requireLenderParticipantId/.test(body) ? 'LENDER(helper)' : '',
    /resolveBorrower|requireBorrowerParticipantId/.test(body) ? 'BORROWER(helper)' : '',
    /customerContext\(/.test(body) ? 'BORROWER|LENDER' : '',
  ].filter(Boolean);
  return [...lists, ...perms, ...misc, ...flags, ...eq.map((r) => `role=${r}`), ...helpers].join('; ') || '-';
}

export function analyse(): { rows: MethodRow[]; raw5xx: string[]; fallbackParticipant: string[] } {
  const rows: MethodRow[] = [];
  const raw5xx: string[] = [];
  const fallbackParticipant: string[] = [];
  const exempt = new Set(middlewareCsrfExemptions());
  for (const file of routeFiles()) {
    const route = routeName(file);
    const src = strip(fs.readFileSync(file, 'utf8'));
    const all = chunks(src);
    for (const m of src.matchAll(RAW_5XX_RE)) {
      if (/\b(err|error|e|ex)\.(message|stack)\b|String\((err|error|e)\)/.test(m[1]) && !/redactInternal|internalErrorMessage/.test(m[1])) raw5xx.push(route);
    }
    if (/participant_id\s*\n?\s*\?\s*BigInt\([^)]*\)\s*\n?\s*:\s*BigInt\(authUserId\)|participant_id\s*\|\|\s*authUserId/.test(src)) fallbackParticipant.push(route);
    const methods = [...new Set([...src.matchAll(METHOD_RE)].map((x) => (x[1] || x[2]) as Method))];
    for (const method of methods) {
      const key = `${method} ${route}`;
      const body = expandedBody(all, method);
      const area = areaOf(route);
      const urlPath = `/api/${route}`;
      let auth: MethodRow['auth'];
      if (isStub(body)) auth = 'STUB_DENIED';
      else if (/x-cron-secret/.test(body) && /timingSafeEqual/.test(body)) auth = 'SECRET';
      else if (/verifyDeliveryCallback|signatureHeader/.test(body)) auth = 'SIGNATURE';
      else if (PUBLIC_ENDPOINTS[key]) auth = 'PUBLIC'; // reviewed: readable without a session (any session is optional)
      else if (AUTH_RE.test(body)) auth = 'SESSION';
      else auth = 'MISSING';

      const hasRole = ROLE_RE.test(body);
      const roleCheck: MethodRow['roleCheck'] =
        auth !== 'SESSION' ? 'N/A' : hasRole ? 'ROUTE' : SERVICE_ENFORCED[key] ? 'SERVICE' : 'NONE';

      const csrf: MethodRow['csrf'] = !MUTATING.has(method)
        ? 'N/A'
        : exempt.has(urlPath)
        ? 'EXEMPT'
        : /requireCsrfForCookieMutation|CsrfProtection\.verifyRequest/.test(body)
        ? 'MIDDLEWARE+ROUTE'
        : 'MIDDLEWARE';

      let ownership: MethodRow['ownership'] = 'N/A';
      if (area === 'CUSTOMER' && /\[[^\]]+\]/.test(route) && auth === 'SESSION') {
        ownership = STAFF_ONLY_RE.test(body) ? 'STAFF_ONLY' : OWNERSHIP_RE.test(body) ? 'CHECKED' : SERVICE_ENFORCED[key] ? 'SERVICE' : 'MISSING';
      }

      const rateLimit: MethodRow['rateLimit'] = RATE_LIMITED[key] ? (RATE_LIMITED[key].test(body) ? 'YES' : 'MISSING') : 'N/A';

      const notes = [
        PUBLIC_ENDPOINTS[key] && auth === 'PUBLIC' ? PUBLIC_ENDPOINTS[key] : '',
        roleCheck === 'SERVICE' ? SERVICE_ENFORCED[key] : '',
        csrf === 'EXEMPT' ? `CSRF exempt: ${CSRF_EXEMPTIONS[urlPath] || 'NO REASON RECORDED'}` : '',
        auth === 'STUB_DENIED' ? 'Refusal stub (decommissioned or prohibited by Model A).' : '',
        auth === 'SECRET' ? 'Shared secret (timing-safe compare).' : '',
        auth === 'SIGNATURE' ? 'Signed callback (HMAC + timestamp).' : '',
      ].filter(Boolean).join(' ');

      rows.push({ route, method, area, auth, roles: auth === 'SESSION' ? rolesSummary(body) : '-', roleCheck, csrf, ownership, rateLimit, notes });
    }
  }
  return { rows, raw5xx: [...new Set(raw5xx)], fallbackParticipant };
}

export function renderMarkdown(rows: MethodRow[]): string {
  const count = (f: (r: MethodRow) => boolean) => rows.filter(f).length;
  const routes = new Set(rows.map((r) => r.route)).size;
  const esc = (s: string) => s.replace(/\|/g, '\\|');
  const lines = [
    '# Route authorisation matrix',
    '',
    'Generated by `npx tsx scripts/security/route-auth-matrix.ts` from the source (static analysis, Phase 77).',
    'Checked on every test run by `tests/phase-77/route-auth-matrix.test.ts`; do not edit by hand.',
    '',
    `Routes: ${routes}. Methods: ${rows.length}. Session-authenticated: ${count((r) => r.auth === 'SESSION')}. Public: ${count((r) => r.auth === 'PUBLIC')}. Refusal stubs: ${count((r) => r.auth === 'STUB_DENIED')}. Shared-secret: ${count((r) => r.auth === 'SECRET')}. Signed callbacks: ${count((r) => r.auth === 'SIGNATURE')}.`,
    '',
    '## How each column is decided',
    '',
    '- **Auth**: SESSION = the handler (or a local helper it calls) verifies the session with `RBACGuard.extractAuthVerified`, `AdminRbacService.authorize`, the lender/borrower auth helpers or `customerContext`. PUBLIC = on the reviewed public list. STUB_DENIED = always refuses. SECRET / SIGNATURE = server-to-server.',
    '- **Role check**: ROUTE = role or permission check in the route; SERVICE = enforced in the service layer (reason in Notes); N/A when there is no session.',
    '- **CSRF**: the middleware checks the double-submit token and Origin on every cookie-authenticated POST/PUT/PATCH/DELETE under /api, except the listed exemptions. +ROUTE = the route checks again.',
    '- **Ownership**: for customer routes with an id in the path. CHECKED = the handler scopes by the caller\'s user/participant; STAFF_ONLY = only staff roles reach it; SERVICE = enforced in the service.',
    '- **Rate limit**: required for sign-in, sign-up, recovery, verification and unsigned webhooks.',
    '',
    '## Open items (owner decision)',
    '',
    ...OPEN_ITEMS.map((o) => `- ${o}`),
    '',
    '## CSRF exemptions',
    '',
    ...middlewareCsrfExemptions().map((p) => `- \`${p}\`: ${CSRF_EXEMPTIONS[p] || 'NO REASON RECORDED'}`),
    '',
    '## Matrix',
    '',
    '| Route | Method | Area | Auth | Roles | Role check | CSRF | Ownership | Rate limit | Notes |',
    '|---|---|---|---|---|---|---|---|---|---|',
    ...rows.map((r) => `| \`${r.route}\` | ${r.method} | ${r.area} | ${r.auth} | ${esc(r.roles)} | ${r.roleCheck} | ${r.csrf} | ${r.ownership} | ${r.rateLimit} | ${esc(r.notes)} |`),
    '',
  ];
  return lines.join('\n');
}
