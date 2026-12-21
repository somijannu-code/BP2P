// Phase 77: an Error that keeps the API's error code, so the screen can show the customer's language.
// The message is exactly the server's text (or the fallback), so English output is unchanged.
export interface ApiErrorBody {
  error?: unknown;
  code?: unknown;
}

export type ApiError = Error & { code?: string };

export function apiError(body: ApiErrorBody | null | undefined, fallback: string): ApiError {
  const msg = typeof body?.error === 'string' && body.error ? body.error : fallback;
  const err = new Error(msg) as ApiError;
  if (typeof body?.code === 'string' && body.code) err.code = body.code;
  return err;
}
