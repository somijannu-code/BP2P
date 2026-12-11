// =============================================================================
// Security & Cryptographic Utilities
// Fulfills: Aadhaar Act Section 29 compliance, PAN Envelope Encryption & Blind Indexing
// Standards: AES-256-GCM Authenticated Encryption, HMAC-SHA256 Blind Indexing
// =============================================================================

import crypto from 'crypto';

export interface EncryptedPayload {
  ciphertextHex: string;
  ivHex: string;
  authTagHex: string;
}

export class SecurityCrypto {
  /**
   * Masks a 12-digit Indian Aadhaar number in strict compliance with Section 29 of the Aadhaar Act.
   * Input: "123456789012" or "1234-5678-9012"
   * Output: "XXXX-XXXX-9012"
   * Under no circumstances is the full 12-digit number stored in operational databases.
   */
  public static maskAadhaar(rawAadhaar: string): string {
    const cleaned = rawAadhaar.replace(/[\s-]/g, '');
    if (cleaned.length !== 12 || !/^\d{12}$/.test(cleaned)) {
      throw new Error('Invalid Aadhaar format: Must contain exactly 12 numeric digits');
    }
    const lastFour = cleaned.slice(-4);
    return `XXXX-XXXX-${lastFour}`;
  }

  /**
   * Scans arbitrary primitives, strings, objects, or nested JSON for raw 12-digit Aadhaar patterns.
   * Compliance: Aadhaar Act 2016 Section 29 & UIDAI Security Regulations.
   * Throws an explicit fail-closed error if any raw 12-digit Aadhaar number is detected.
   */
  public static assertNoRawAadhaar(data: unknown, fieldPath: string = 'payload'): void {
    if (data === null || data === undefined) return;

    if (typeof data === 'string') {
      const trimmed = data.trim();

      // Do not treat legitimate bank account numbers, phone numbers, or UUIDs as Aadhaar
      if (
        fieldPath.toLowerCase().includes('accountnumber') ||
        fieldPath.toLowerCase().includes('phone') ||
        fieldPath.toLowerCase().includes('mobile') ||
        trimmed.startsWith('+') ||
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed)
      ) {
        return;
      }

      const cleaned = trimmed.replace(/[\s-]/g, '');
      // Aadhaar 12-digit pattern: UIDAI specification strictly starts with 2-9 and has 12 numeric digits
      if (/^[2-9]\d{11}$/.test(cleaned)) {
        throw new Error(
          `AADHAAR_STORAGE_PROHIBITED: Raw 12-digit Aadhaar number detected at '${fieldPath}'. ` +
          `Collection or storage of raw 12-digit Aadhaar numbers is strictly prohibited under UIDAI Section 29 policy.`
        );
      }
      // Check embedded 12-digit patterns in text
      const embeddedMatch = /(?:^|[^0-9])([2-9]\d{3}[\s-]?\d{4}[\s-]?\d{4})(?:$|[^0-9])/.exec(trimmed);
      if (embeddedMatch) {
        throw new Error(
          `AADHAAR_STORAGE_PROHIBITED: Embedded 12-digit Aadhaar pattern detected at '${fieldPath}'. ` +
          `Collection or storage of raw Aadhaar numbers is strictly prohibited under UIDAI Section 29 policy.`
        );
      }
      return;
    }

    if (Array.isArray(data)) {
      for (let i = 0; i < data.length; i++) {
        this.assertNoRawAadhaar(data[i], `${fieldPath}[${i}]`);
      }
      return;
    }

    if (typeof data === 'object') {
      for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
        // Special check on field names like 'aadhaar', 'uid', 'aadhaarNumber'
        const lowerKey = key.toLowerCase();
        if (
          (lowerKey.includes('aadhaar') || lowerKey.includes('aadhar')) &&
          !lowerKey.includes('masked') &&
          !lowerKey.includes('last4') &&
          !lowerKey.includes('hash') &&
          !lowerKey.includes('token')
        ) {
          if (typeof value === 'string' && value.replace(/[\s-]/g, '').length === 12) {
            throw new Error(
              `AADHAAR_STORAGE_PROHIBITED: Raw Aadhaar field '${fieldPath}.${key}' is prohibited under UIDAI Section 29 policy.`
            );
          }
        }
        this.assertNoRawAadhaar(value, `${fieldPath}.${key}`);
      }
    }
  }

  /**
   * Masks a 10-character Indian Permanent Account Number (PAN).
   * Input: "ABCDE1234F"
   * Output: "ABCDE****F"
   */
  public static maskPan(rawPan: string): string {
    const cleaned = rawPan.trim().toUpperCase();
    if (cleaned.length !== 10 || !/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/.test(cleaned)) {
      throw new Error('Invalid PAN format: Must match standard Indian PAN pattern');
    }
    return `${cleaned.slice(0, 5)}****${cleaned.slice(-1)}`;
  }

  /**
   * Generates a deterministic HMAC-SHA256 blind index for exact-match database lookups
   * Enables querying encrypted fields (e.g. `WHERE pan_blind_index = ?`) without decrypting rows.
   */
  public static generateBlindIndex(value: string, secretSalt?: string): string {
    const salt = secretSalt || process.env.BLIND_INDEX_SALT || 'default_dev_salt_change_in_prod';
    const normalized = value.trim().toUpperCase();
    return crypto.createHmac('sha256', salt).update(normalized).digest('hex');
  }

  /**
   * Encrypts sensitive plaintext using AES-256-GCM authenticated encryption
   */
  public static encrypt(plaintext: string, secretKeyHex?: string): EncryptedPayload {
    const key = secretKeyHex
      ? Buffer.from(secretKeyHex, 'hex')
      : Buffer.from(process.env.ENCRYPTION_MASTER_KEY || '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef', 'hex');

    const iv = crypto.randomBytes(12); // Standard 96-bit IV for AES-GCM
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);

    let ciphertext = cipher.update(plaintext, 'utf8', 'hex');
    ciphertext += cipher.final('hex');
    const authTag = cipher.getAuthTag();

    return {
      ciphertextHex: ciphertext,
      ivHex: iv.toString('hex'),
      authTagHex: authTag.toString('hex'),
    };
  }

  /**
   * Decrypts AES-256-GCM ciphertext and validates authentication tag
   */
  public static decrypt(payload: EncryptedPayload, secretKeyHex?: string): string {
    const key = secretKeyHex
      ? Buffer.from(secretKeyHex, 'hex')
      : Buffer.from(process.env.ENCRYPTION_MASTER_KEY || '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef', 'hex');

    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(payload.ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(payload.authTagHex, 'hex'));

    let decrypted = decipher.update(payload.ciphertextHex, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
  }

  /**
   * Generates a non-sequential, cryptographically secure pseudonym for marketplace discovery.
   * Format: BORROWER-XXXXXXXX (e.g. BORROWER-7K9W2X4A)
   * Complies with DPDP Act 2023 & RBI Paragraph 40 by preventing correlation to sequential IDs.
   */
  public static generateBorrowerPseudonym(): string {
    const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // Exclude ambiguous chars (0, O, 1, I)
    const bytes = crypto.randomBytes(8);
    let code = '';
    for (let i = 0; i < 8; i++) {
      code += chars[bytes[i] % chars.length];
    }
    return `BORROWER-${code}`;
  }

  /**
   * Generates an RFC 4122 UUID v4 suitable for public discovery payloads without an all-digit
   * 12-hex node tail, avoiding spurious 12-digit Aadhaar/DLP pattern matches.
   */
  public static generatePublicUuid(): string {
    for (;;) {
      const uuid = crypto.randomUUID();
      if (!/-[0-9]{12}$/.test(uuid)) {
        return uuid;
      }
    }
  }
}
