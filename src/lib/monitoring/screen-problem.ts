// =============================================================================
// Phase 96: what a crashed page may tell us. The browser sends the kind of error, the page (numbers and codes removed)
// and the script position. Never the error message, the address query, form values or who the person is: an error
// message can quote what somebody typed.
// =============================================================================

export interface ScreenProblem { kind: string; page: string; at: string | null }

const KIND = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;

/** "/lender/marketplace/42?x=1" → "/lender/marketplace/:id". Anything that is not a plain word is replaced. */
export function pageShape(path: unknown): string {
  const p = String(path ?? '').split(/[?#]/)[0];
  if (!p.startsWith('/') || p.startsWith('//')) return '/unknown';
  return p.split('/').slice(0, 8).map((s) => (s === '' || /^[a-z][a-z-]{0,39}$/.test(s) ? s : ':id')).join('/').slice(0, 160) || '/';
}

/** First script position in a stack: "chunk-abc.js:12:345". The rest of the stack is dropped. */
export function firstPosition(stack: unknown): string | null {
  const m = String(stack ?? '').match(/([A-Za-z0-9_.-]{1,80}\.js):(\d{1,7}):(\d{1,7})/);
  return m ? `${m[1]}:${m[2]}:${m[3]}` : null;
}

export function cleanProblem(input: { kind?: unknown; page?: unknown; at?: unknown }): ScreenProblem {
  return { kind: KIND.test(String(input?.kind ?? '')) ? String(input.kind) : 'Error', page: pageShape(input?.page), at: firstPosition(input?.at) };
}

let lastReported = '';
/** Browser only. One report per kind and page; failures are ignored. */
export function reportScreenProblem(error: unknown): void {
  if (typeof window === 'undefined') return;
  const e = error as { name?: unknown; stack?: unknown } | null;
  const body = JSON.stringify(cleanProblem({ kind: e?.name, page: window.location.pathname, at: e?.stack }));
  if (body === lastReported) return;
  lastReported = body;
  fetch('/api/v1/client-errors', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true, credentials: 'omit' }).catch(() => undefined);
}
