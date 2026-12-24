// Phase 96: Next.js calls this for errors that no route or page caught itself (caught ones already go through
// internalErrorMessage). Logged by Next.js; here operators are alerted, if ALERT_WEBHOOK_URL is set.
import type { Instrumentation } from 'next';

export const onRequestError: Instrumentation.onRequestError = async (err, _request, context) => {
  if (process.env.NEXT_RUNTIME === 'edge') return;
  const { sendAlert } = await import('./lib/infra/alerts');
  const e = err as { name?: string; digest?: string };
  // routePath is the pattern ("/admin/borrowers/[id]"), never the address with a customer number in it.
  sendAlert({ kind: 'UNCAUGHT_SERVER_ERROR', key: `${e?.name || 'Error'}|${context.routePath}`, summary: `Uncaught server error (${e?.name || 'Error'}) in ${context.routePath}`, reference: e?.digest });
};
