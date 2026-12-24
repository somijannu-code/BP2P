// Phase 96: a page crashed in somebody's browser. Open to signed-out visitors (the sign-in page can crash too), so it
// stores nothing, answers the same whatever it is sent, and counts at most 20 reports per address in 15 minutes.
import { NextRequest, NextResponse } from 'next/server';
import { THROTTLE_RULES, throttle } from '@/lib/security/request-throttle';
import { sendAlert } from '@/lib/infra/alerts';
import { cleanProblem } from '@/lib/monitoring/screen-problem';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const done = new NextResponse(null, { status: 204 });
  if (await throttle(req, THROTTLE_RULES.screenProblem)) return done;
  const text = await req.text().catch(() => '');
  if (!text || text.length > 2000) return done;
  try {
    const p = cleanProblem(JSON.parse(text) || {});
    console.error(`[screen-problem] ${p.kind} on ${p.page}${p.at ? ` at ${p.at}` : ''}`);
    sendAlert({ kind: 'SCREEN_PROBLEM', key: `${p.kind}|${p.page}`, summary: `A page crashed in a browser: ${p.page} (${p.kind})`, detail: p.at || undefined });
  } catch { /* not JSON: ignored */ }
  return done;
}
