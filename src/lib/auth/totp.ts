// =============================================================================
// RFC 6238 TOTP Multi-Factor Authentication (MFA) Utility
// Pure Node.js crypto implementation (HMAC-SHA1, 6-digit, 30s time step)
// =============================================================================

import crypto from 'crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Encode(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';

  for (let i = 0; i < buffer.length; i++) {
    value = (value << 8) | buffer[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function base32Decode(str: string): Buffer {
  const cleaned = str.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export class TotpMfa {
  public static generateSecret(numBytes = 20): string {
    return base32Encode(crypto.randomBytes(numBytes));
  }

  public static buildOtpAuthUri(email: string, secret: string, issuer?: string): string {
    const effectiveIssuer = issuer || process.env.TOTP_ISSUER || 'LenDenClub-Staging';
    const label = encodeURIComponent(`${effectiveIssuer}:${email}`);
    return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(effectiveIssuer)}&algorithm=SHA1&digits=6&period=30`;
  }

  public static generateCode(secret: string, timestampMs = Date.now(), stepSeconds = 30): string {
    const key = base32Decode(secret);
    const counter = Math.floor(timestampMs / 1000 / stepSeconds);
    const counterBuf = Buffer.alloc(8);
    counterBuf.writeBigUInt64BE(BigInt(counter));

    const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
    const offset = hmac[hmac.length - 1] & 0x0f;
    const binary =
      ((hmac[offset] & 0x7f) << 24) |
      ((hmac[offset + 1] & 0xff) << 16) |
      ((hmac[offset + 2] & 0xff) << 8) |
      (hmac[offset + 3] & 0xff);

    const otp = binary % 1_000_000;
    return otp.toString().padStart(6, '0');
  }

  public static verifyCode(
    secret: string,
    code: string,
    timestampMs = Date.now(),
    windowSteps = 1
  ): boolean {
    if (!secret || !code || !/^\d{6}$/.test(code.trim())) {
      return false;
    }
    const providedBuf = Buffer.from(code.trim());
    for (let step = -windowSteps; step <= windowSteps; step++) {
      const candidate = this.generateCode(secret, timestampMs + step * 30_000);
      const candidateBuf = Buffer.from(candidate);
      if (candidateBuf.length === providedBuf.length && crypto.timingSafeEqual(candidateBuf, providedBuf)) {
        return true;
      }
    }
    return false;
  }
}
