// =============================================================================
// Environment & Configuration Security Validator
// Phase 9 Security Hardening: Startup configuration validation with fail-closed gates
// Enforces: No hardcoded secrets, minimum key length, safe defaults, zero leakage
// =============================================================================

export interface EnvValidationResult {
  isValid: boolean;
  environment: string;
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
    'DATABASE_URL',
    'POSTGRES_USER',
    'POSTGRES_PASSWORD',
    'JWT_SECRET',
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
    const isProd = environment === 'production';
    const missingRequired: string[] = [];
    const weakKeys: string[] = [];
    const warnings: string[] = [];

    // Check production required variables
    if (isProd) {
      for (const key of this.REQUIRED_ENV_VARS_PROD) {
        if (!env[key] || env[key]?.trim() === '') {
          missingRequired.push(key);
        }
      }
    }

    // Check key strengths
    const jwtSecret = env.JWT_SECRET || '';
    if (jwtSecret && (jwtSecret.length < 32 || jwtSecret.includes('dev_insecure'))) {
      weakKeys.push('JWT_SECRET (must be at least 32 characters and not contain dev defaults)');
    }

    const masterKey = env.ENCRYPTION_MASTER_KEY || '';
    if (masterKey && masterKey.length !== 64 && masterKey.length !== 32) {
      weakKeys.push('ENCRYPTION_MASTER_KEY (must be 64-hex-char or 32-byte key)');
    }

    const salt = env.BLIND_INDEX_SALT || '';
    if (salt && salt.includes('default_dev_salt')) {
      weakKeys.push('BLIND_INDEX_SALT (contains insecure dev default)');
    }

    // Check Sandbox Execution Invariant
    const isRbiRegistrationGranted = env.IS_RBI_REGISTRATION_GRANTED === 'true';
    const financialEnv = (env.FINANCIAL_ENVIRONMENT || 'sandbox').toLowerCase();
    const liveBankingAllowed = false; // Permanently hardcoded fail-closed in code

    if (isRbiRegistrationGranted) {
      warnings.push('CRITICAL: IS_RBI_REGISTRATION_GRANTED cannot be true without documentary RBI CoR grant.');
    }

    if (financialEnv !== 'sandbox') {
      warnings.push('CRITICAL: FINANCIAL_ENVIRONMENT must remain sandbox in current phase.');
    }

    const isValid = missingRequired.length === 0 && (isProd ? weakKeys.length === 0 : true);

    return {
      isValid,
      environment,
      missingRequired,
      weakKeys,
      warnings,
      isProductionReady: false, // Permanently false until KMS + CoR + Audit
      executionGateStatus: {
        isRbiRegistrationGranted: false,
        financialEnvironment: 'sandbox',
        liveBankingAllowed: false,
      },
    };
  }

  /**
   * Asserts valid configuration on server startup; throws and halts if critical checks fail in production.
   */
  public static assertSafeStartup(env: NodeJS.ProcessEnv = process.env): void {
    const res = this.validate(env);
    if (!res.isValid && res.environment === 'production') {
      throw new Error(
        `FATAL STARTUP SECURITY VIOLATION: Missing required configuration: ${res.missingRequired.join(', ')}. ` +
        `Weak keys: ${res.weakKeys.join(', ')}.`
      );
    }
  }

  /**
   * Redacts sensitive secrets from log strings or objects.
   */
  public static sanitizeForLog(data: any): any {
    if (typeof data === 'string') {
      return data
        .replace(/[A-Z]{5}[0-9]{4}[A-Z]/g, (pan) => `${pan.slice(0, 5)}****${pan.slice(-1)}`)
        .replace(/\b\d{4}\s?\d{4}\s?(\d{4})\b/g, 'XXXX-XXXX-$1')
        .replace(/Bearer\s+[A-Za-z0-9-_=.]+/gi, 'Bearer [REDACTED]')
        .replace(/password(=|:\s*)[^\s&,]+/gi, 'password=[REDACTED]');
    }

    if (typeof data === 'object' && data !== null) {
      const sanitized: any = Array.isArray(data) ? [] : {};
      for (const [k, v] of Object.entries(data)) {
        const lowerKey = k.toLowerCase();
        if (
          lowerKey.includes('password') ||
          lowerKey.includes('secret') ||
          lowerKey.includes('token') ||
          lowerKey.includes('privatekey') ||
          lowerKey.includes('authorization')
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
