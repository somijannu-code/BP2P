// =============================================================================
// Bankscart Centralized Environment & Domain Configuration
// Phase 16 — Bankscart Branding & Environment Foundation
// Unified configuration supporting Local Development, Test, Staging,
// and Future Production Domains (www.bankscart.com & app.bankscart.com).
// =============================================================================

export type AppEnvironment = 'development' | 'test' | 'staging' | 'production';

export interface AppConfig {
  /** Runtime execution environment */
  appEnv: AppEnvironment;
  /** Whether the environment is production */
  isProduction: boolean;
  /** Whether the environment is staging */
  isStaging: boolean;
  /** Whether the environment is local development */
  isDevelopment: boolean;
  /** Whether the environment is automated test/CI */
  isTest: boolean;

  /** Primary marketing & public portal domain (e.g., www.bankscart.com) */
  mainDomain: string;
  /** Application portal domain (e.g., app.bankscart.com) */
  appDomain: string;
  /** Base URL for the frontend application */
  appBaseUrl: string;
  /** Base URL for backend API operations */
  apiBaseUrl: string;

  /**
   * Cookie domain for shared subdomains (e.g. .bankscart.com).
   * MUST BE undefined in local development to prevent browser rejection on localhost.
   */
  cookieDomain?: string;
  /** Primary session cookie name */
  sessionCookieName: string;
  /** Primary CSRF protection cookie name */
  csrfCookieName: string;
  /** Legacy session cookie name for backward compatibility */
  legacySessionCookieName: string;
  /** Legacy CSRF protection cookie name for backward compatibility */
  legacyCsrfCookieName: string;

  /** Allowed CORS origins for cross-domain API access */
  corsAllowedOrigins: string[];

  /** Branding metadata */
  branding: {
    brandName: string;
    tagline: string;
    supportEmail: string;
    grievanceEmail: string;
    operationsAddress: string;
    legalEntityName: string;
  };
}

export type EnvInput = NodeJS.ProcessEnv | Record<string, string | undefined>;

/**
 * Validates whether a given string is a syntactically valid HTTP/HTTPS URL.
 */
export function isValidUrl(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Resolves and validates environment configuration based on process.env.
 */
export function getAppConfig(env: EnvInput = process.env): AppConfig {
  const rawEnv = (env.APP_ENV || env.NODE_ENV || 'development').toLowerCase();
  let appEnv: AppEnvironment;

  if (rawEnv === 'production' || rawEnv === 'prod') {
    appEnv = 'production';
  } else if (rawEnv === 'staging' || rawEnv === 'stage') {
    appEnv = 'staging';
  } else if (rawEnv === 'test') {
    appEnv = 'test';
  } else {
    appEnv = 'development';
  }

  const isProd = appEnv === 'production';
  const isStaging = appEnv === 'staging';
  const isDev = appEnv === 'development';
  const isTest = appEnv === 'test';

  // Domain resolution with production defaults
  const mainDomain = (
    env.MAIN_DOMAIN ||
    (isProd ? 'www.bankscart.com' : isStaging ? 'staging.bankscart.com' : 'localhost:3000')
  ).trim();

  const appDomain = (
    env.APP_DOMAIN ||
    (isProd ? 'app.bankscart.com' : isStaging ? 'app-staging.bankscart.com' : 'localhost:3000')
  ).trim();

  // Base URLs
  let appBaseUrl = (
    env.APP_BASE_URL ||
    (isProd
      ? 'https://app.bankscart.com'
      : isStaging
      ? (env.STAGING_BASE_URL || 'https://app-staging.bankscart.com')
      : 'http://localhost:3000')
  ).trim().replace(/\/$/, '');

  if (!isValidUrl(appBaseUrl)) {
    // Fail safe to localhost in dev/test, or standard https in prod
    appBaseUrl = isProd ? 'https://app.bankscart.com' : 'http://localhost:3000';
  }

  let apiBaseUrl = (
    env.API_BASE_URL ||
    `${appBaseUrl}/api`
  ).trim().replace(/\/$/, '');

  if (!isValidUrl(apiBaseUrl)) {
    apiBaseUrl = `${appBaseUrl}/api`;
  }

  // Cookie domain: STRICT SAFETY IN LOCAL DEVELOPMENT
  // In development and test, cookieDomain MUST NOT be set to prevent localhost cookies being rejected.
  let cookieDomain: string | undefined = undefined;
  if (isProd) {
    cookieDomain = env.COOKIE_DOMAIN ? env.COOKIE_DOMAIN.trim() : '.bankscart.com';
  } else if (isStaging && env.COOKIE_DOMAIN) {
    cookieDomain = env.COOKIE_DOMAIN.trim();
  }

  // CORS origins
  const corsAllowedOrigins: string[] = [];
  if (env.CORS_ALLOWED_ORIGINS) {
    for (const origin of env.CORS_ALLOWED_ORIGINS.split(',')) {
      const trimmed = origin.trim().replace(/\/$/, '');
      if (trimmed && isValidUrl(trimmed)) {
        corsAllowedOrigins.push(trimmed);
      }
    }
  } else if (isProd) {
    corsAllowedOrigins.push('https://www.bankscart.com', 'https://app.bankscart.com');
  } else if (isStaging) {
    corsAllowedOrigins.push('https://staging.bankscart.com', 'https://app-staging.bankscart.com');
  } else {
    corsAllowedOrigins.push('http://localhost:3000', 'http://127.0.0.1:3000');
  }

  return {
    appEnv,
    isProduction: isProd,
    isStaging,
    isDevelopment: isDev,
    isTest,
    mainDomain,
    appDomain,
    appBaseUrl,
    apiBaseUrl,
    cookieDomain,
    sessionCookieName: 'bankscart_session',
    csrfCookieName: 'bankscart_csrf',
    legacySessionCookieName: 'ldc_session',
    legacyCsrfCookieName: 'ldc_csrf',
    corsAllowedOrigins,
    branding: {
      brandName: 'Bankscart',
      tagline: 'Transparent P2P Lending Marketplace',
      supportEmail: (env.SUPPORT_EMAIL || 'support@example.invalid').trim(),
      grievanceEmail: (env.GRIEVANCE_EMAIL || 'grievance@example.invalid').trim(),
      operationsAddress: (
        env.OPERATIONS_ADDRESS || '[Designated Operations Address Pending Formal Registration]'
      ).trim(),
      legalEntityName: (env.LEGAL_ENTITY_NAME || 'Bankscart [Entity Pending Registration]').trim(),
    },
  };
}

export function isProduction(env: EnvInput = process.env): boolean {
  return getAppConfig(env).isProduction;
}

export function isStaging(env: EnvInput = process.env): boolean {
  return getAppConfig(env).isStaging;
}

export function isDevelopment(env: EnvInput = process.env): boolean {
  return getAppConfig(env).isDevelopment;
}

export function isTest(env: EnvInput = process.env): boolean {
  return getAppConfig(env).isTest;
}

/**
 * Determines whether raw email verification tokens and simulation links
 * are permitted to be returned to the client.
 * Strictly permitted ONLY in explicit local development or test environments.
 * Staging, production, and ambiguous configurations FAIL CLOSED.
 */
export function isDevVerificationSimulationAllowed(env: EnvInput = process.env): boolean {
  const raw = (env.APP_ENV || env.NODE_ENV || '').toLowerCase().trim();
  const isExplicitDev = raw === 'development' || raw === 'dev' || raw === 'local';
  const isExplicitTest = raw === 'test';

  if (!isExplicitDev && !isExplicitTest) {
    return false;
  }

  const config = getAppConfig(env);
  if (config.isProduction || config.isStaging) {
    return false;
  }
  return true;
}
