// Phase 94: the only place that talks to a push service. Tests replace it with setPushTransport(); without that, a test
// run refuses to send, so no test can ever reach the outside.
export interface PushRequest { endpoint: string; headers: Record<string, string>; body: Buffer }
export type PushTransport = (req: PushRequest) => Promise<{ status: number }>;

const TIMEOUT_MS = 4000;

const overHttp: PushTransport = async (req) => {
  if ((process.env.APP_ENV || '').toLowerCase() === 'test' || process.env.NODE_ENV === 'test') throw new Error('PUSH_BLOCKED_IN_TESTS');
  const res = await fetch(req.endpoint, { method: 'POST', headers: req.headers, body: new Uint8Array(req.body), redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) });
  return { status: res.status };
};

let transport: PushTransport = overHttp;
export const pushTransport = (): PushTransport => transport;
export function setPushTransport(t: PushTransport | null): void { transport = t ?? overHttp; }
