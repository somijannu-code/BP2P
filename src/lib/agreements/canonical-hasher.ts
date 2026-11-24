// =============================================================================
// Canonical Agreement Terms Hasher
// Phase 25: Deterministic Cryptographic SHA-256 Hashing of Agreement Terms
// =============================================================================

import { createHash } from 'crypto';
import { CanonicalAgreementTerms } from './types';

/**
 * Recursively sort object keys for deterministic canonical JSON stringification
 */
export function canonicalizeTerms(value: any): any {
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'bigint') {
    return value.toString();
  }
  if (Array.isArray(value)) {
    return value.map(canonicalizeTerms);
  }
  if (typeof value === 'object') {
    const sortedKeys = Object.keys(value).sort();
    const result: Record<string, any> = {};
    for (const key of sortedKeys) {
      result[key] = canonicalizeTerms(value[key]);
    }
    return result;
  }
  return value;
}

/**
 * Generate SHA-256 cryptographic hash of canonicalized agreement terms
 */
export function hashCanonicalTerms(terms: CanonicalAgreementTerms): string {
  const canonical = canonicalizeTerms(terms);
  const serialized = JSON.stringify(canonical);
  return createHash('sha256').update(serialized, 'utf8').digest('hex');
}

/**
 * Generate SHA-256 cryptographic hash of any object or string
 */
export function hashPayload(payload: any): string {
  const canonical = canonicalizeTerms(payload);
  const serialized = typeof canonical === 'string' ? canonical : JSON.stringify(canonical);
  return createHash('sha256').update(serialized, 'utf8').digest('hex');
}
