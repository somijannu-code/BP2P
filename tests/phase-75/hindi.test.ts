// Phase 75: Hindi language support — dictionary completeness, placeholders, fallback, per-user saved
// language, Hindi lifecycle notifications, translated help articles and statuses, and English unchanged.
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { PostgresConnectionManager } from '../../src/db/client';
import { en } from '../../src/lib/i18n/en';
import { hi } from '../../src/lib/i18n/hi';
import { translate, placeholders, normaliseLang, langFromCookieHeader, LEGAL_TRANSLATION_NOTE, type MessageKey } from '../../src/lib/i18n';
import { getLanguageForUser, setLanguageForUser, languageForParticipant } from '../../src/lib/i18n/preference';
import { notify, LIFECYCLE_TEMPLATES, type LifecycleEvent } from '../../src/lib/notifications/lifecycle';
import { LIFECYCLE_TEMPLATES_HI } from '../../src/lib/notifications/lifecycle-hi';
import { helpArticles } from '../../src/lib/help/articles';
import { helpArticlesHi } from '../../src/lib/help/articles-hi';
import { statusLabel } from '../../src/lib/ui/format';
import { PHRASES_HI, LEGAL_PHRASES_HI, PHRASES_ENGLISH_ONLY } from '../../src/lib/i18n/phrases-hi';
import { translatePhrase } from '../../src/lib/i18n';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');
const DEVANAGARI = /[\u0900-\u097F]/;

export async function runPhase75HindiTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 75: Hindi language support');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, cond: boolean, detail?: unknown) => {
    if (cond) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`75H ${name}: ${JSON.stringify(detail ?? '').slice(0, 220)}`); console.log(`  ✗ ${name}`); }
  };
  const saved = { ...process.env };
  try {
    // ---- Dictionaries --------------------------------------------------------------------------
    const enKeys = Object.keys(en).sort();
    const hiKeys = Object.keys(hi).sort();
    check('75H.1 every English key has a Hindi translation and vice versa',
      enKeys.length === hiKeys.length && enKeys.every((k, i) => k === hiKeys[i]),
      { onlyEn: enKeys.filter((k) => !(k in hi)), onlyHi: hiKeys.filter((k) => !(k in en)) });
    const empty = [...enKeys.filter((k) => !String((en as any)[k]).trim()), ...hiKeys.filter((k) => !String((hi as any)[k]).trim())];
    check('75H.2 no empty strings in either language', empty.length === 0, empty);
    const mismatch = enKeys.filter((k) => JSON.stringify(placeholders((en as any)[k])) !== JSON.stringify(placeholders((hi as any)[k])));
    check('75H.3 placeholders match in every translation', mismatch.length === 0, mismatch);
    const notHindi = hiKeys.filter((k) => k !== 'help.englishOriginal' && !DEVANAGARI.test((hi as any)[k]));
    check('75H.4 Hindi strings are written in Devanagari', notHindi.length === 0, notHindi);
    check('75H.5 the legal note says the English version prevails',
      hi['lang.legalNote'] === LEGAL_TRANSLATION_NOTE && LEGAL_TRANSLATION_NOTE === 'हिन्दी अनुवाद केवल सुविधा के लिए है; अंग्रेज़ी संस्करण मान्य होगा');

    // ---- translate() --------------------------------------------------------------------------
    check('75H.6 English is the default and is unchanged',
      translate('en', 'nav.b.apply') === 'Apply for a loan' && translate('en', 'b.home.hello', { name: 'Asha' }) === 'Hello, Asha'
      && translate('en', 'shell.rbiCaveat').startsWith('RBI does not accept any responsibility'));
    check('75H.7 Hindi translation with placeholders', translate('hi', 'b.home.hello', { name: 'आशा' }) === 'नमस्ते, आशा' && translate('hi', 'kfs.emiDay', { day: 5 }) === 'हर महीने की 5 तारीख़');
    const backup = (hi as any)['common.refresh'];
    (hi as any)['common.refresh'] = '';
    const fb = translate('hi', 'common.refresh');
    (hi as any)['common.refresh'] = backup;
    check('75H.8 a missing Hindi string falls back to English', fb === 'Refresh', fb);
    check('75H.9 unknown language and cookie values fall back to English',
      normaliseLang('fr') === 'en' && normaliseLang('HI') === 'hi' && langFromCookieHeader('a=1; bkc_lang=hi') === 'hi'
      && langFromCookieHeader('bkc_lang=xx') === 'en' && langFromCookieHeader(null) === 'en');
    check('75H.10 statuses in Hindi, English unchanged', statusLabel('PENDING_CHECKER', 'hi') === 'दूसरी मंज़ूरी का इंतज़ार'
      && statusLabel('GRADE_A', 'hi') === 'ग्रेड A' && statusLabel('PENDING_CHECKER') === 'Waiting for second approval'
      && statusLabel('GRADE_A') === 'Grade A' && statusLabel('SOMETHING_NEW', 'hi') === 'Something new');

    // ---- Notifications ------------------------------------------------------------------------
    const events = Object.keys(LIFECYCLE_TEMPLATES) as LifecycleEvent[];
    const missingHi = events.filter((e) => !LIFECYCLE_TEMPLATES_HI[e]);
    check('75H.11 every lifecycle notification has a Hindi version', missingHi.length === 0, missingHi);
    const d = { entityKey: 'x', reference: 'BKC-1', amountPaise: '1234500', dueDate: '2027-01-05', daysPastDue: 12 };
    const rendered = events.filter((e) => LIFECYCLE_TEMPLATES_HI[e]).map((e) => `${LIFECYCLE_TEMPLATES_HI[e]!.title(d)} ${LIFECYCLE_TEMPLATES_HI[e]!.body(d)}`);
    check('75H.12 Hindi notifications render with amounts and no blanks', rendered.every((s) => DEVANAGARI.test(s) && !/undefined|null/.test(s))
      && rendered.some((s) => s.includes('₹12,345')), rendered.find((s) => /undefined|null/.test(s)));

    // ---- Saved language + Hindi delivery (PGlite) -----------------------------------------------
    const db: any = await PostgresConnectionManager.getClient();
    const tag = crypto.randomBytes(4).toString('hex');
    const mk = async (n: number) => {
      const p = await db.query(
        `INSERT INTO participants (participant_type, mobile_number, email, status) VALUES ('BORROWER', $1, $2, 'PENDING_VERIFICATION') RETURNING id;`,
        [`8${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`, `p75.${n}.${tag}@sandbox.test`]
      );
      const pid = Number(p.rows[0].id);
      const a = await db.query(
        `INSERT INTO auth_users (email, password_hash, password_salt, role, participant_id, email_verified, status)
         VALUES ($1, 'h', 's', 'BORROWER', $2, false, 'ACTIVE') RETURNING id;`,
        [`p75.${n}.${tag}@sandbox.test`, pid]
      );
      return { pid, uid: Number(a.rows[0].id) };
    };
    const H = await mk(1);
    const E = await mk(2);
    const col = await db.query(`SELECT column_default FROM information_schema.columns WHERE table_name = 'participants' AND column_name = 'preferred_language';`);
    check('75H.13 migration 065 adds preferred_language defaulting to English', col.rows.length === 1 && /en/.test(String(col.rows[0].column_default)), col.rows);
    check('75H.14 new customers default to English', (await getLanguageForUser(H.uid, db)).language === 'en');
    const set = await setLanguageForUser(H.uid, 'hi', db);
    check('75H.15 choosing Hindi is saved and read back (persists across devices)', set.persisted && (await getLanguageForUser(H.uid, db)).language === 'hi'
      && (await languageForParticipant(H.pid, db)) === 'hi');
    let bad = '';
    try { await setLanguageForUser(H.uid, 'fr', db); } catch (e: any) { bad = String(e?.message || e); }
    check('75H.16 only English or Hindi can be saved', bad.startsWith('INVALID_LANGUAGE') && (await languageForParticipant(H.pid, db)) === 'hi', bad);
    let dbBlocked = false;
    try { await db.query(`UPDATE participants SET preferred_language = 'xx' WHERE id = $1;`, [H.pid]); } catch { dbBlocked = true; }
    check('75H.17 the database rejects other language codes', dbBlocked);

    for (const k of ['EMAIL_PROVIDER_NAME', 'EMAIL_PROVIDER_API_URL', 'EMAIL_PROVIDER_API_KEY', 'EMAIL_FROM_ADDRESS']) delete process.env[k];
    await notify('EMI_DUE_TODAY', [H.pid, E.pid], { entityKey: `installment:t75${tag}`, reference: 'BKC-75', amountPaise: 500000 }, db);
    const row = async (pid: number) => (await db.query(`SELECT title, message FROM in_app_notifications WHERE recipient_id = $1 AND event_key = $2;`, [pid, `EMI_DUE_TODAY:installment:t75${tag}`])).rows[0];
    const hRow = await row(H.pid);
    const eRow = await row(E.pid);
    check('75H.18 a Hindi-preference customer gets the notification in Hindi', hRow?.title === 'EMI आज देय है' && /₹5,000/.test(hRow?.message) && DEVANAGARI.test(hRow?.message), hRow);
    check('75H.19 an English-preference customer still gets it in English', eRow?.title === 'EMI due today' && !DEVANAGARI.test(eRow?.message), eRow);
    await setLanguageForUser(H.uid, 'en', db);
    check('75H.20 switching back to English is saved', (await languageForParticipant(H.pid, db)) === 'en');

    // ---- Help articles --------------------------------------------------------------------------
    const g = { configured: false, name: 'To be appointed', email: null, telephone: null };
    const enA = helpArticles(g);
    const hiA = helpArticlesHi(g);
    check('75H.21 every help article has a Hindi version with the same id and audience',
      enA.length === hiA.length && enA.every((a) => hiA.some((h) => h.id === a.id && h.audience === a.audience && h.answer.length === a.answer.length)),
      enA.filter((a) => !hiA.some((h) => h.id === a.id)).map((a) => a.id));
    check('75H.22 Hindi help keeps the live numbers (limits, days)', hiA.find((a) => a.id === 'limits')!.answer.join(' ').includes('₹50,000')
      && hiA.every((a) => DEVANAGARI.test(a.question) && a.answer.every((p) => p.trim().length > 0)));
    check('75H.23 Hindi help makes no assured-return or registration claims', !hiA.some((a) => /गारंटीड रिटर्न|सुनिश्चित रिटर्न|RBI से पंजीकृत/.test(a.answer.join(' '))));

    // ---- Wiring (source guards) -------------------------------------------------------------------
    const portal = read('src/components/layout/PortalShell.tsx');
    check('75H.24 language switch shows only where asked (customer portals), English footer kept',
      /showLanguageSwitch = false/.test(portal) && read('src/components/borrower/BorrowerAppShell.tsx').includes('showLanguageSwitch')
      && read('src/components/lender/LenderAppShell.tsx').includes('showLanguageSwitch') && !read('src/components/admin/AdminAppShell.tsx').includes('showLanguageSwitch')
      && portal.includes('{RBI_CAVEAT}'));
    check('75H.25 portal layouts start in the cookie language (no flash)', read('src/app/borrower/layout.tsx').includes('getRequestLang')
      && read('src/app/lender/layout.tsx').includes('getRequestLang') && read('src/app/help/page.tsx').includes('helpArticlesHi'));
    const route = read('src/app/api/v1/me/language/route.ts');
    check('75H.26 language route: borrowers/lenders only, CSRF on change', route.includes("requireExactRole(auth, ['BORROWER', 'LENDER'])") && route.includes('requireCsrfForCookieMutation'));
    check('75H.27 Hindi legal text always shows the English original', read('src/components/borrower/KeyFactStatement.tsx').includes('EnglishOriginal')
      && read('src/components/borrower/LatePaymentChargeNotice.tsx').includes('EnglishOriginal') && read('src/components/help/HelpCentre.tsx').includes("help.englishOriginal"));
    check('75H.28 agreement legal content is not translated', !read('src/lib/esign/agreement.ts').includes('i18n'));
    const used = new Set<string>();
    for (const f of ['src/components/layout/PortalShell.tsx', 'src/components/borrower/BorrowerAppShell.tsx', 'src/components/lender/LenderAppShell.tsx', 'src/components/borrower/KeyFactStatement.tsx',
      'src/components/borrower/LoanCoolingOffAndStatement.tsx', 'src/components/borrower/LatePaymentChargeNotice.tsx', 'src/components/help/HelpCentre.tsx', 'src/app/help/page.tsx',
      'src/app/borrower/page.tsx', 'src/app/lender/page.tsx', 'src/app/borrower/apply/page.tsx', 'src/app/lender/marketplace/page.tsx', 'src/app/lender/investments/page.tsx']) {
      for (const m of read(f).matchAll(/\bt(?:r)?\('([a-zA-Z0-9_.]+)'/g)) used.add(m[1]);
    }
    const unknown = [...used].filter((k) => !(k in en));
    check('75H.29 every key used in the UI exists', unknown.length === 0, unknown);
    check('75H.30 dictionary is typed (MessageKey)', ((k: MessageKey) => k)('nav.home') === 'nav.home');

    // ---- Phase 76: fixed-phrase translations (tp / tpv / LegalPhrase) ----------------------------
    const walk = (d: string): string[] => fs.readdirSync(path.join(process.cwd(), d), { withFileTypes: true })
      .flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.tsx') ? [path.join(d, e.name)] : []));
    const uiFiles = ['src/app/borrower', 'src/app/lender', 'src/components/borrower', 'src/components/lender', 'src/components/onboarding', 'src/components/notifications', 'src/components/public', 'src/app/reset-password', 'src/components/account'].flatMap(walk)
      .concat(['src/components/layout/Header.tsx', 'src/components/layout/Footer.tsx', 'src/app/login/page.tsx']);
    const phrasesUsed = new Set<string>();
    const legalUsed = new Set<string>();
    const unquote = (x: string) => x.replace(/\\'/g, "'").replace(/\\\\/g, '\\');
    for (const f of uiFiles) {
      const src = read(f);
      for (const m of src.matchAll(/\btpv?\('((?:[^'\\]|\\.)*)'/g)) phrasesUsed.add(unquote(m[1]));
      for (const m of src.matchAll(/<LegalPhrase text=\{'((?:[^'\\]|\\.)*)'\} \/>/g)) legalUsed.add(unquote(m[1]));
    }
    const untranslated = [...phrasesUsed].filter((k) => !PHRASES_HI[k] && !PHRASES_ENGLISH_ONLY.has(k));
    check('75H.31 every tp()/tpv() phrase has Hindi or is deliberately English-only', phrasesUsed.size > 900 && untranslated.length === 0, untranslated.slice(0, 10));
    check('75H.32 every LegalPhrase has a Hindi convenience translation', legalUsed.size >= 20 && [...legalUsed].every((k) => !!LEGAL_PHRASES_HI[k]), [...legalUsed].filter((k) => !LEGAL_PHRASES_HI[k]));
    // Public site (22 Dec 2026): "/" and /reset-password follow the language cookie, the header has the switch,
    // section labels translate, and risk notices keep the authoritative English (LegalPhrase).
    const homeSrc = read('src/app/page.tsx');
    check('75H.32a "/" and /reset-password render inside the language provider (cookie, not saved to a profile)',
      homeSrc.includes('getRequestLang') && homeSrc.includes('persist={false}') && read('src/app/reset-password/layout.tsx').includes('persist={false}'));
    check('75H.32b the public header has the English/Hindi switch and translated section labels',
      read('src/components/layout/Header.tsx').includes('<LanguageSwitch') && ['How it works', 'You choose', 'Safeguards', 'FAQ'].every((k) => !!PHRASES_HI[k]));
    const landing = read('src/components/public/PublicLandingView.tsx');
    check('75H.32c public risk notices use LegalPhrase with a Hindi convenience translation',
      (landing.match(/LegalPhrase/g) || []).length >= 5 && read('src/components/layout/Footer.tsx').includes('<LegalPhrase')
      && !!LEGAL_PHRASES_HI['No. Loans are unsecured; there are no assured or promised returns, and loss of principal is possible.']
      && !!LEGAL_PHRASES_HI['No. P2P loans are unsecured. Bankscart does not guarantee your principal or any interest. If a borrower does not repay, you can lose some or all of the money you lent.']);
    const allPhrase = { ...PHRASES_HI, ...LEGAL_PHRASES_HI };
    const badPhrase = Object.entries(allPhrase).filter(([k, v]) => !v.trim() || !DEVANAGARI.test(v)
      || placeholders(k).join() !== placeholders(v).join()
      || [...new Set((k.match(/\d[\d,]*/g) || []).map((n) => n.replace(/,+$/, '')))].some((n) => !v.includes(n)));
    check('75H.33 phrase translations are non-empty Devanagari and keep placeholders, numbers and amounts', badPhrase.length === 0, badPhrase.slice(0, 5));
    check('75H.34 English phrase output is exactly the English text', translatePhrase('en', 'Active loans') === 'Active loans' && translatePhrase('en', 'Something not in the map') === 'Something not in the map');
    check('75H.35 Hindi phrase falls back to English when there is no entry', translatePhrase('hi', 'Active loans') === PHRASES_HI['Active loans'] && translatePhrase('hi', 'Unlisted phrase') === 'Unlisted phrase');
    const legalSrc = read('src/lib/i18n/client.tsx');
    check('75H.36 LegalPhrase keeps the authoritative English and adds the convenience note in Hindi',
      /if \(!hindi\) return <>\{text\}<\/>;/.test(legalSrc) && /\{text\}\s*<span lang="hi"[\s\S]*LEGAL_TRANSLATION_NOTE/.test(legalSrc));
    check('75H.37 declarations and consents are not swapped out for Hindi (never inside tp())',
      Object.keys(LEGAL_PHRASES_HI).every((k) => !phrasesUsed.has(k)));
  } catch (e: any) {
    errors.push(`75H UNEXPECTED: ${String(e?.stack || e).slice(0, 300)}`);
    console.log(`  ✗ unexpected error: ${String(e?.message || e)}`);
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  }
  return { passed, failed: errors.length, errors };
}
