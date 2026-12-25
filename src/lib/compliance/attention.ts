// Phase 93: "What needs attention" in the compliance centre. Each line is given only to roles that may open its screen,
// so nobody else learns that a possible match or a suspicious-activity case exists.
import type { DatabaseClient } from '@/db/client';
import { ADMIN_PAGE_ACCESS } from '@/lib/admin/page-access';
import { formatIndiaDate } from '@/lib/ui/format';
import { seesSanctionsCases } from './maker-checker';
import { rescreeningSummary } from './rescreening';
import { kycRefreshSchemaReady, refreshRows } from './kyc-refresh';
import { countOpen } from './suspicious-activity';
import { providersSummary } from './provider-register';

export interface AttentionItem { label: string; text: string; tone: 'ok' | 'warn' | 'bad'; href: string }
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export async function complianceAttention(db: Pick<DatabaseClient, 'query'>, role: string): Promise<{ schemaReady: boolean; items: AttentionItem[] }> {
  if (!(await kycRefreshSchemaReady(db))) return { schemaReady: false, items: [] };
  const may = (href: string) => Boolean(ADMIN_PAGE_ACCESS[href]?.roles?.includes(role));
  const items: AttentionItem[] = [];
  if (may('/admin/rescreening')) {
    const s = await rescreeningSummary(db);
    if (s.schemaReady) {
      const last = s.lastCompletedOn ? `Last finished ${formatIndiaDate(s.lastCompletedOn)}` : 'Never finished';
      const open = s.openMatches ? `; ${plural(s.openMatches, 'possible match', 'possible matches')} to review` : '';
      const extra = s.latest?.status === 'STOPPED' ? '; the latest check stopped' : s.latest?.failed ? `; ${plural(s.latest.failed, 'customer')} could not be checked` : '';
      items.push({ label: 'Customers checked against sanctions lists', text: last + open + extra, tone: s.overdue || s.openMatches ? 'bad' : extra ? 'warn' : 'ok', href: '/admin/rescreening' });
    }
  }
  if (may('/admin/kyc-refresh')) {
    const rows = await refreshRows(db, { withoutMatches: !seesSanctionsCases(role) });
    const over = rows.filter((r) => r.status === 'OVERDUE').length;
    const soon = rows.filter((r) => r.status === 'DUE_SOON').length;
    items.push({ label: 'KYC refresh', text: `${over} overdue, ${soon} due in the next 90 days`, tone: over ? 'bad' : soon ? 'warn' : 'ok', href: '/admin/kyc-refresh' });
  }
  if (may('/admin/suspicious-activity')) {
    const n = await countOpen(db);
    items.push({ label: 'Suspicious activity', text: n ? `${plural(n, 'open case')}` : 'No open cases', tone: n ? 'warn' : 'ok', href: '/admin/suspicious-activity' });
  }
  if (may('/admin/providers-register')) {
    const p = await providersSummary(db);
    if (p) items.push({ label: 'Outside providers', text: `${plural(p.reviewsOverdue, 'review')} overdue, ${p.noReviewDate} with no review date, ${p.notAssessedThisYear} not assessed this year`, tone: p.reviewsOverdue ? 'bad' : p.noReviewDate || p.notAssessedThisYear ? 'warn' : 'ok', href: '/admin/providers-register' });
  }
  return { schemaReady: true, items };
}
