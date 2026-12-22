// Phase 83: public site in Hindi, strict TLS mode for node-postgres, and the Mac schedule for daily jobs.
import * as fs from 'fs';
import * as path from 'path';
import { withStrictSslMode } from '../../src/db/strict-ssl-url';
import { PHRASES_HI } from '../../src/lib/i18n/phrases-hi';
import { translatePhrase } from '../../src/lib/i18n';

export async function runPhase83Tests(): Promise<{ passed: number; failed: number; errors: string[] }> {
  console.log('\n=============================================================================');
  console.log(' Phase 83: public site Hindi, strict sslmode, daily-jobs schedule');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, cond: boolean, detail?: unknown) => {
    if (cond) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`${name}: ${JSON.stringify(detail ?? '')}`); console.log(`  ✗ ${name}`); }
  };
  const read = (f: string) => fs.readFileSync(path.join(process.cwd(), f), 'utf8');
  const base = 'postgres://u:p@ep-x.example.neon.tech/db';

  // ---- strict sslmode ----
  for (const m of ['require', 'prefer', 'verify-ca', 'REQUIRE']) {
    check(`83.1 sslmode=${m} becomes verify-full`, new URL(withStrictSslMode(`${base}?sslmode=${m}&channel_binding=require`)).searchParams.get('sslmode') === 'verify-full');
  }
  const keep = withStrictSslMode(`${base}?sslmode=require&channel_binding=require`);
  check('83.2 other parameters, user and host are kept', new URL(keep).searchParams.get('channel_binding') === 'require' && new URL(keep).hostname === 'ep-x.example.neon.tech' && new URL(keep).username === 'u');
  check('83.3 disable, verify-full, no sslmode and libpq-compat URLs are left alone',
    withStrictSslMode(`${base}?sslmode=disable`) === `${base}?sslmode=disable`
    && withStrictSslMode(`${base}?sslmode=verify-full`) === `${base}?sslmode=verify-full`
    && withStrictSslMode(base) === base
    && withStrictSslMode(`${base}?uselibpqcompat=true&sslmode=require`) === `${base}?uselibpqcompat=true&sslmode=require`);
  check('83.4 empty or unparseable values pass through', withStrictSslMode('') === '' && withStrictSslMode('not a url') === 'not a url');
  check('83.5 the app pool, the migration script and the vault rekey use it',
    read('src/db/client.ts').includes('connectionString: withStrictSslMode(databaseUrl)')
    && read('scripts/ops/neon-migrate-with-backup.ts').includes('connectionString: withStrictSslMode(directUrl)')
    && read('scripts/ops/vault-rekey.ts').includes('connectionString: withStrictSslMode(dbUrl)'));

  // ---- public site in Hindi ----
  const landing = read('src/components/public/PublicLandingView.tsx');
  check('83.6 the landing page uses translated phrases throughout', (landing.match(/\btpv?\('/g) || []).length >= 120);
  check('83.7 Hindi for the hero, the CTA and the header sections',
    translatePhrase('hi', 'Start lending') !== 'Start lending' && translatePhrase('hi', 'Apply for a loan') !== 'Apply for a loan'
    && ['How it works', 'You choose', 'Safeguards', 'FAQ'].every((k) => !!PHRASES_HI[k]));
  check('83.8 the landing still says the platform is not registered and has no auto-invest or promised returns',
    landing.includes('is not yet registered with the Reserve Bank of India') && landing.includes('There is no auto-invest')
    && landing.includes('there are no assured or promised returns'));
  check('83.9 no earnings calculator was added (borrower EMI example only)', !/expected return|earn up to|projected earnings/i.test(landing));
  check('83.10 /reset-password is translated and has the language switch', read('src/app/reset-password/page.tsx').includes('<LanguageSwitch') && !!PHRASES_HI['Reset your password']);

  // ---- launchd schedule ----
  const plist = read('scripts/ops/launchd/com.bankscart.daily-jobs.plist.template');
  const installer = read('scripts/ops/install-daily-jobs.sh');
  check('83.11 the schedule runs jobs:daily at 00:20 and 17:40', plist.includes('jobs:daily') && /<integer>0<\/integer><key>Minute<\/key><integer>20<\/integer>/.test(plist) && /<integer>17<\/integer><key>Minute<\/key><integer>40<\/integer>/.test(plist));
  check('83.12 the installer never prints the secret and validates the plist',
    installer.includes("grep -q '^CRON_SECRET='") && !/echo[^\n]*CRON_SECRET=/.test(installer) && !/cat [^\n]*\.env\.local/.test(installer) && installer.includes('plutil -lint'));
  check('83.13 removal keeps the plist instead of deleting it', installer.includes('--remove') && !/\brm\b/.test(installer));

  console.log(`\n  Phase 83 suite: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
