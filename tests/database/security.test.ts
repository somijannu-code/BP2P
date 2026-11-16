// =============================================================================
// Security, Aadhaar Masking & Encryption Automated Test Suite
// Verifies: UIDAI Sec 29 masking, PAN blind indexing, and AES-256-GCM envelope encryption
// =============================================================================

import { SecurityCrypto } from '../../src/lib/security/crypto';

export async function runSecurityTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
  let passed = 0;
  let failed = 0;
  const errors: string[] = [];

  function assert(condition: boolean, testName: string) {
    if (condition) {
      passed++;
      console.log(`  ✓ ${testName}`);
    } else {
      failed++;
      errors.push(`Assertion failed: ${testName}`);
      console.error(`  ✗ ${testName}`);
    }
  }

  console.log('\n--- Running Security, PII Masking & Crypto Tests ---');

  // Test 1: Aadhaar Masking (UIDAI Section 29 Compliance)
  try {
    const masked1 = SecurityCrypto.maskAadhaar('543210987654');
    assert(masked1 === 'XXXX-XXXX-7654', 'Mask 12-digit continuous Aadhaar to XXXX-XXXX-7654');

    const masked2 = SecurityCrypto.maskAadhaar('1234-5678-9012');
    assert(masked2 === 'XXXX-XXXX-9012', 'Mask formatted Aadhaar to XXXX-XXXX-9012');

    // Invalid formats must throw error
    let invalidLengthRejected = false;
    try {
      SecurityCrypto.maskAadhaar('123456');
    } catch {
      invalidLengthRejected = true;
    }
    assert(invalidLengthRejected, 'Rejects invalid Aadhaar with less than 12 digits');
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  // Test 2: PAN Masking
  try {
    const maskedPan = SecurityCrypto.maskPan('BNZPR1234K');
    assert(maskedPan === 'BNZPR****K', 'Mask PAN to BNZPR****K');

    let invalidPanRejected = false;
    try {
      SecurityCrypto.maskPan('INVALID123');
    } catch {
      invalidPanRejected = true;
    }
    assert(invalidPanRejected, 'Rejects invalid PAN format');
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  // Test 3: Blind Index Determinism & Privacy
  try {
    const pan = 'BNZPR1234K';
    const index1 = SecurityCrypto.generateBlindIndex(pan);
    const index2 = SecurityCrypto.generateBlindIndex('bnzpr1234k'); // Case-insensitive normalization
    assert(index1 === index2, 'Blind index is deterministic across casing');
    assert(index1.length === 64, 'Blind index is a 64-character SHA-256 hex string');
    assert(!index1.includes(pan), 'Blind index does not leak raw PAN in plaintext');
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  // Test 4: AES-256-GCM Envelope Encryption & Decryption Round-Trip
  try {
    const sensitiveData = JSON.stringify({
      bankAccountNumber: '918273645019',
      ifsc: 'HDFC0001234',
      accountHolder: 'Ramesh Sharma',
    });

    const encrypted = SecurityCrypto.encrypt(sensitiveData);
    assert(Boolean(encrypted.ciphertextHex), 'Data encrypted to ciphertext');
    assert(Boolean(encrypted.ivHex), 'Initialization Vector (IV) generated');
    assert(Boolean(encrypted.authTagHex), 'GCM Authentication tag generated');

    const decrypted = SecurityCrypto.decrypt(encrypted);
    assert(decrypted === sensitiveData, 'Decrypted plaintext matches original sensitive payload');
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  return { passed, failed, errors };
}
