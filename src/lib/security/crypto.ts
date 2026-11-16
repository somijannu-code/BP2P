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
}
