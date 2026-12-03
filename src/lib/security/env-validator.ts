// =============================================================================
// Environment & Configuration Security Validator
// Phase 9 & Phase 13 Security Hardening: Startup validation across
// development, test, staging, and production profiles with fail-closed gates.
// =============================================================================

export interface EnvValidationResult {
  isValid: boolean;
  environment: string;
  appEnvironment: string;
  missingRequired: string[];
  weakKeys: string[];
  warnings: string[];
  isProductionReady: boolean;
  executionGateStatus: {
    isRbiRegistrationGranted: boolean;
    financialEnvironment: string;
    liveBankingAllowed: boolean;
  };
}

export class EnvironmentSecurityValidator {
  private static readonly REQUIRED_ENV_VARS_PROD = [
    'NODE_ENV',
    'APP_ENV',
    'DATABASE_URL',
    'SESSION_SECRET',
    'CSRF_SECRET',
    'ENCRYPTION_MASTER_KEY',
    'BLIND_INDEX_SALT',
    'DOCUMENT_VAULT_MASTER_KEY',
    'DOCUMENT_VAULT_TOKEN_SECRET',
  ];

  private static readonly REQUIRED_ENV_VARS_STAGING = [
    'DATABASE_URL',
    'SESSION_SECRET',
    'CSRF_SECRET',
    'ENCRYPTION_MASTER_KEY',
    'BLIND_INDEX_SALT',
    'DOCUMENT_VAULT_MASTER_KEY',
    'DOCUMENT_VAULT_TOKEN_SECRET',
  ];

  /**
   * Validates application environment configuration and returns detailed security status.
   */
  public static validate(env: NodeJS.ProcessEnv = process.env): EnvValidationResult {
    const environment = env.NODE_ENV || 'development';
    const appEnvironment = (env.APP_ENV || environment).toLowerCase();
    const isProd = environment === 'production' && appEnvironment !== 'staging';
    const isStaging = appEnvironment === 'staging';
    const missingRequired: string[] = [];
    const weakKeys: string[] = [];
    const warnings: string[] = [];

    if (isStaging) {
      for (const key of this.REQUIRED_ENV_VARS_STAGING) {
        if (!env[key] || env[key]?.trim() === '') {
          missingRequired.push(key);
        }
      }
      if ((env.ENABLE_DEV_PERSONA_SWITCH || '').toLowerCase() === 'true') {
        weakKeys.push('ENABLE_DEV_PERSONA_SWITCH (must be false in staging)');
      }
    } else if (isProd) {
      for (const key of this.REQUIRED_ENV_VARS_PROD) {
        if (!env[key] || env[key]?.trim() === '') {
          missingRequired.push(key);
        }
      }
      if ((env.ENABLE_DEV_PERSONA_SWITCH || '').toLowerCase() === 'true') {
        weakKeys.push('ENABLE_DEV_PERSONA_SWITCH (must be false in production)');
      }
    }

    // Check key strengths
    const sessionSecret = env.SESSION_SECRET || '';
    if (
      sessionSecret &&
      (sessionSecret.length < 32 ||
        sessionSecret.includes('dev_insecure') ||
        sessionSecret.includes('REPLACE_WITH'))
    ) {
      weakKeys.push('SESSION_SECRET (must be at least 32 random characters with no placeholders)');
    }

    const csrfSecret = env.CSRF_SECRET || '';
    if (
      csrfSecret &&
      (csrfSecret.length < 32 || csrfSecret.includes('REPLACE_WITH') || csrfSecret.includes('dev_insecure'))
    ) {
      weakKeys.push('CSRF_SECRET (must be at least 32 random characters with no placeholders)');
    }

    const jwtSecret = env.JWT_SECRET || '';
    if (jwtSecret && (jwtSecret.length < 32 || jwtSecret.includes('dev_insecure'))) {
      weakKeys.push('JWT_SECRET (must be at least 32 characters and not contain dev defaults)');
    }

    const masterKey = env.ENCRYPTION_MASTER_KEY || '';
    if (
      masterKey &&
      ((masterKey.length !== 64 && masterKey.length !== 32) || masterKey.includes('REPLACE_WITH'))
    ) {
      weakKeys.push('ENCRYPTION_MASTER_KEY (must be 64-hex-char or 32-byte key)');
    }

    const salt = env.BLIND_INDEX_SALT || '';
    if (salt && (salt.includes('default_dev_salt') || salt.includes('REPLACE_WITH'))) {
      weakKeys.push('BLIND_INDEX_SALT (contains insecure dev default or placeholder)');
    }

    const dbUrl = env.DATABASE_URL || '';
    if ((isStaging || isProd) && dbUrl && /postgres(?:_bootstrap)?:/i.test(dbUrl)) {
      warnings.push('DATABASE_URL should use a least-privilege application role, not a PostgreSQL superuser.');
    }

    // Check Sandbox Execution Invariant
    const isRbiRegistrationGranted = env.IS_RBI_REGISTRATION_GRANTED === 'true';
    const financialEnv = (env.FINANCIAL_ENVIRONMENT || 'sandbox').toLowerCase();

    if (isRbiRegistrationGranted) {
      warnings.push('CRITICAL: IS_RBI_REGISTRATION_GRANTED cannot be true without documentary RBI CoR grant.');
    }

    if (financialEnv !== 'sandbox') {
      warnings.push('CRITICAL: FINANCIAL_ENVIRONMENT must remain sandbox in current phase.');
    }

    const strictProfile = isProd || isStaging;
    const isValid = missingRequired.length === 0 && (strictProfile ? weakKeys.length === 0 : true);

    const rbiGrantedEnv = (env.RBI_REGISTRATION_STATUS || '').trim().toUpperCase() === 'GRANTED';
    const nofCompliantEnv = (env.RBI_NOF_STATUS || '').trim().toUpperCase() === 'COMPLIANT';
    const liveBankingAllowed =
      financialEnv === 'production' &&
      isRbiRegistrationGranted &&
      rbiGrantedEnv &&
      nofCompliantEnv &&
      false; // Anti-bypass: static env check never authorizes live banking without DB dual-control verification

    return {
      isValid,
      environment,
      appEnvironment,
      missingRequired,
      weakKeys,
      warnings,
      isProductionReady: false, // Permanently false until CoR + NOF + Trustee Bank + External Audit
      executionGateStatus: {
        isRbiRegistrationGranted: false,
        financialEnvironment: financialEnv === 'production' ? 'production' : 'sandbox',
        liveBankingAllowed,
      },
    };
  }

  /**
   * Asserts valid configuration on server startup; throws and halts if critical checks fail in staging/production.
   */
  public static assertSafeStartup(env: NodeJS.ProcessEnv = process.env): void {
    const res = this.validate(env);
    if (!res.isValid && (res.environment === 'production' || res.appEnvironment === 'staging')) {
      throw new Error(
        `FATAL STARTUP SECURITY VIOLATION [${res.appEnvironment}]: Missing required configuration: ${res.missingRequired.join(', ')}. ` +
          `Weak keys: ${res.weakKeys.join(', ')}.`
      );
    }
  }

  /**
   * Redacts sensitive secrets & Indian regulatory PII from log strings or objects.
   */
  public static sanitizeForLog(data: any): any {
    if (typeof data === 'string') {
      return data
        .replace(/[A-Z]{5}[0-9]{4}[A-Z]/g, (pan) => `${pan.slice(0, 5)}****${pan.slice(-1)}`)
        .replace(/\b\d{4}\s?\d{4}\s?(\d{4})\b/g, 'XXXX-XXXX-$1')
        .replace(/Bearer\s+[A-Za-z0-9-_=.]+/gi, 'Bearer [REDACTED]')
        .replace(/ldc_session=[^;\s]+/gi, 'ldc_session=[REDACTED]')
        .replace(/bankscart_session=[^;\s]+/gi, 'bankscart_session=[REDACTED]')
        .replace(/ldc_csrf=[^;\s]+/gi, 'ldc_csrf=[REDACTED]')
        .replace(/bankscart_csrf=[^;\s]+/gi, 'bankscart_csrf=[REDACTED]')
        .replace(/password(=|:\s*)[^\s&,]+/gi, 'password=[REDACTED]')
        .replace(/postgresql:\/\/[^:]+:[^@]+@/gi, 'postgresql://[USER]:[REDACTED]@');
    }

    if (typeof data === 'object' && data !== null) {
      const sanitized: any = Array.isArray(data) ? [] : {};
      for (const [k, v] of Object.entries(data)) {
        const lowerKey = k.toLowerCase();
        if (
          lowerKey.includes('password') ||
          lowerKey.includes('secret') ||
          lowerKey.includes('token') ||
          lowerKey.includes('session') ||
          lowerKey.includes('csrf') ||
          lowerKey.includes('privatekey') ||
          lowerKey.includes('authorization') ||
          lowerKey.includes('cookie') ||
          lowerKey.includes('accountnumber') ||
          lowerKey.includes('account_number')
        ) {
          sanitized[k] = '[REDACTED]';
        } else if (lowerKey === 'pan' && typeof v === 'string') {
          sanitized[k] = `${v.slice(0, 5)}****${v.slice(-1)}`;
        } else if (lowerKey === 'aadhaar' && typeof v === 'string') {
          sanitized[k] = `XXXX-XXXX-${v.replace(/[\s-]/g, '').slice(-4)}`;
        } else if (typeof v === 'object' && v !== null) {
          sanitized[k] = this.sanitizeForLog(v);
        } else {
          sanitized[k] = v;
        }
      }
      return sanitized;
    }

    return data;
  }
}
