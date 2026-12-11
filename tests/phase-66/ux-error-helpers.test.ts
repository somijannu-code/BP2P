// Phase 66 (UX audit): error text shown to customers and returned by APIs never leaks internals.
import { friendlyErrorMessage } from '../../src/lib/ui/friendly-error';
import { internalErrorMessage, isInternalErrorText, looksLikeInternalLeak, redactInternal } from '../../src/lib/http/safe-error';
import fs from 'fs';
import path from 'path';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

export async function runPhase66UxErrorHelperTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 66: Customer-safe error messages');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`66 ${name}: ${JSON.stringify(detail ?? '').slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };
  const origError = console.error;
  console.error = () => {};
  try {
    const db = friendlyErrorMessage(new Error('column mu.display_name does not exist'));
    check('66.1 database text is replaced on screen', !/column|display_name/.test(db) && db.length > 10, db);
    check('66.2 HTTP 500 text becomes a plain sentence', !/HTTP|500/.test(friendlyErrorMessage(new Error('HTTP 500: Failed to load borrower dashboard.'))));
    check('66.3 network failure explains the connection', /connection/i.test(friendlyErrorMessage(new TypeError('Failed to fetch'))));
    check('66.4 expired session asks to sign in again', /sign in again/i.test(friendlyErrorMessage(new Error('AUTH_REQUIRED: no session'))));
    check('66.5 deliberate app errors keep their message without the code', friendlyErrorMessage(new Error('INVALID_PAYLOAD: Amount must be at least ₹5,000.')) === 'Amount must be at least ₹5,000.');
    check('66.6 a support reference from the server is kept', /reference 1a2b3c4d/.test(friendlyErrorMessage(new Error('Something went wrong on our side. Please try again. If it keeps happening, contact support with reference 1a2b3c4d.'))));

    check('66.7 server: SQL errors are internal', isInternalErrorText('relation "x" does not exist') && isInternalErrorText('duplicate key value violates unique constraint'));
    check('66.8 server: coded app errors are not internal', !isInternalErrorText('STATUTORY_CAP_EXCEEDED: Exposure above ₹50,00,000.'));
    const hidden = internalErrorMessage(new Error('column p.full_name does not exist'));
    check('66.9 server: 500 response text carries a reference, never the SQL', !/full_name|column/.test(hidden) && /reference [a-f0-9]{8}/.test(hidden), hidden);
    check('66.11 invalid UUID input text is treated as internal', isInternalErrorText('invalid input syntax for type uuid: "0"') && !/uuid/.test(friendlyErrorMessage(new Error('invalid input syntax for type uuid: "0"'))));
    check('66.10 server: deliberate app error passes through', internalErrorMessage(new Error('INVALID_STATE: Already withdrawn.')) === 'INVALID_STATE: Already withdrawn.');

    // 66.12: every state-changing request a screen sends carries the CSRF token (sign-in is the only exemption).
    const root = path.resolve(__dirname, '../../src');
    const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.tsx') ? [path.join(d, e.name)] : []));
    const walkTs = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walkTs(path.join(d, e.name)) : e.name.endsWith('.ts') ? [path.join(d, e.name)] : []));
    const missing: string[] = [];
    for (const file of walk(root)) {
      if (file.endsWith(path.join('app', 'login', 'page.tsx'))) continue;
      const src = fs.readFileSync(file, 'utf8');
      const re = /fetch\(\s*[^,]+,\s*\{/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(src))) {
        let depth = 0;
        let k = m.index + m[0].length - 1;
        for (; k < src.length; k++) {
          if (src[k] === '{') depth++;
          else if (src[k] === '}' && --depth === 0) break;
        }
        const opts = src.slice(m.index + m[0].length - 1, k + 1);
        if (/method:\s*['"](POST|PUT|PATCH|DELETE)/.test(opts) && !/csrf/i.test(opts)) {
          missing.push(`${path.relative(root, file)}:${src.slice(0, m.index).split('\n').length}`);
        }
      }
    }
    check('66.12 every screen write request sends the CSRF token', missing.length === 0, missing);

    // 66.13–66.15: route error text and invented institutions
    check('66.13 leak detector: SQL text is redacted, a plain not-found sentence is kept',
      looksLikeInternalLeak('column mu.display_name does not exist') && !looksLikeInternalLeak('Loan request does not exist.')
        && redactInternal('Loan request does not exist.') === 'Loan request does not exist.'
        && /reference [a-f0-9]{8}/.test(String(redactInternal('invalid input syntax for type uuid: "0"'))));
    const apiRoot = path.join(root, 'app', 'api');
    const routeFiles = walkTs(apiRoot);
    const rawReturns = routeFiles.filter((f) => /\berror: (msg|message|errorMessage|err\.message|error\.message|e\.message)\b(?!\.replace)/.test(fs.readFileSync(f, 'utf8')));
    check('66.14 no API route returns raw error text without redactInternal', rawReturns.length === 0, rawReturns.map((f) => path.relative(root, f)));
    const invented = [...walk(root), ...walkTs(root)].filter((f) => /ICICI|LenDenClub|Innofin/.test(fs.readFileSync(f, 'utf8')));
    check('66.15 no real bank, trustee or other company is named as Bankscart\'s partner in the code', invented.length === 0, invented.map((f) => path.relative(root, f)));
  } finally {
    console.error = origError;
  }
  console.log(`\n  Phase 66 error-helper suite: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
