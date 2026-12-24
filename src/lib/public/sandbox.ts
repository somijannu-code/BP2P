/** True unless the financial environment is explicitly production (same rule as the document watermark). */
export function isSandboxEnvironment(env: Record<string, string | undefined> = process.env): boolean {
  return String(env.FINANCIAL_ENVIRONMENT || 'sandbox').toLowerCase() !== 'production';
}
