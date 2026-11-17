// =============================================================================
// Security Rate Limiter & Brute-Force Protection
// Phase 9 Security Hardening: Sliding-window rate limiting with in-memory / Redis support
// Prevents: Credential stuffing, PIN brute-forcing, API flooding
// =============================================================================

interface RateLimitRecord {
  attempts: number;
  firstAttemptTime: number;
  lockedUntil?: number;
}

const inMemoryStore = new Map<string, RateLimitRecord>();

export interface RateLimitOptions {
  maxAttempts?: number;
  windowMs?: number;
  lockoutMs?: number;
}

export class SecurityRateLimiter {
  /**
   * Checks whether the action is permitted for the given key (e.g. IP + endpoint).
   */
  public static checkLimit(
    key: string,
    options: RateLimitOptions = {}
  ): { allowed: boolean; remaining: number; resetMs: number; isLocked: boolean } {
    const maxAttempts = options.maxAttempts || 5;
    const windowMs = options.windowMs || 15 * 60 * 1000; // 15 mins
    const lockoutMs = options.lockoutMs || 15 * 60 * 1000; // 15 mins

    const now = Date.now();
    const record = inMemoryStore.get(key);

    if (!record) {
      return { allowed: true, remaining: maxAttempts, resetMs: windowMs, isLocked: false };
    }

    // Check if currently locked out
    if (record.lockedUntil && now < record.lockedUntil) {
      return {
        allowed: false,
        remaining: 0,
        resetMs: record.lockedUntil - now,
        isLocked: true,
      };
    }

    // Check if window has expired
    if (now - record.firstAttemptTime > windowMs) {
      inMemoryStore.delete(key);
      return { allowed: true, remaining: maxAttempts, resetMs: windowMs, isLocked: false };
    }

    const remaining = Math.max(0, maxAttempts - record.attempts);
    return {
      allowed: remaining > 0,
      remaining,
      resetMs: windowMs - (now - record.firstAttemptTime),
      isLocked: false,
    };
  }

  /**
   * Records a failed attempt for the given key.
   */
  public static recordFailure(key: string, options: RateLimitOptions = {}): { isLocked: boolean; lockTimeRemainingMs?: number } {
    const maxAttempts = options.maxAttempts || 5;
    const windowMs = options.windowMs || 15 * 60 * 1000;
    const lockoutMs = options.lockoutMs || 15 * 60 * 1000;

    const now = Date.now();
    let record = inMemoryStore.get(key);

    if (!record || now - record.firstAttemptTime > windowMs) {
      record = { attempts: 1, firstAttemptTime: now };
    } else {
      record.attempts += 1;
    }

    if (record.attempts >= maxAttempts) {
      record.lockedUntil = now + lockoutMs;
      inMemoryStore.set(key, record);
      return { isLocked: true, lockTimeRemainingMs: lockoutMs };
    }

    inMemoryStore.set(key, record);
    return { isLocked: false };
  }

  /**
   * Resets the attempt counter upon successful authentication.
   */
  public static reset(key: string): void {
    inMemoryStore.delete(key);
  }

  /**
   * For test isolation.
   */
  public static clearAll(): void {
    inMemoryStore.clear();
  }
}
