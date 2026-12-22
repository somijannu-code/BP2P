// =============================================================================
// Content-Security-Policy (Phase 63). Edge-runtime safe (no Node APIs).
// Scripts: per-request nonce + 'strict-dynamic' — no 'unsafe-inline' and no 'unsafe-eval'
// (eval is allowed only in local development, where React Refresh needs it).
// Styles keep 'unsafe-inline' (Tailwind/React style attributes); style injection cannot run code.
// =============================================================================

export function generateCspNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

export function buildContentSecurityPolicy(nonce: string, opts: { isDevelopment: boolean }): string {
  const scriptSrc = ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'"];
  if (opts.isDevelopment) scriptSrc.push("'unsafe-eval'");
  return [
    "default-src 'self'",
    `script-src ${scriptSrc.join(' ')}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    // Deepvue Device Intelligence collector (Phase 67); the SDK script itself loads via strict-dynamic.
    "connect-src 'self' https://sidc.deepvue.ai",
    "worker-src 'self'",
    "manifest-src 'self'",
    "media-src 'self' blob:",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
}
