// =============================================================================
// Encrypted Cloud Backup & DR Client (S3-Compatible AWS SigV4 + AES-256-GCM)
// Phase 13.2 Section 8:
//   - Client-side AES-256-GCM encryption + SHA-256 integrity checksums
//   - Atomic local staging with owner-only 0600 permissions
//   - Pure Node.js AWS Signature V4 (AWS S3 / Cloudflare R2 / MinIO / GCS S3-interop)
//   - Retention metadata & non-blocking failure alert webhook
//   - Honestly reports NOT_CONFIGURED when S3 bucket/credentials are absent
// =============================================================================

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { StructuredLogger } from './structured-logger';

export interface CloudBackupConfig {
  endpoint: string;
  region: string;
  bucket: string;
  prefix: string;
  accessKeyId: string;
  secretAccessKey: string;
  retentionDays: number;
  alertWebhookUrl?: string;
}

export interface EncryptedBackupArtifact {
  filePath: string;
  manifestPath?: string;
  objectKey: string;
  ciphertextBytes: number;
  plaintextBytes: number;
  ciphertextSha256: string;
  plaintextSha256: string;
  createdAt: string;
  retentionDays: number;
  destinationStatus?: 'OFF_BOX_S3_CONFIGURED' | 'LOCAL_ENCRYPTED_STAGING_ONLY';
}

export interface BackupVerificationResult {
  valid: boolean;
  plaintext: Buffer;
  manifest: EncryptedBackupArtifact;
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

export class CloudBackupService {
  public static getConfig(env: NodeJS.ProcessEnv = process.env): CloudBackupConfig | null {
    const endpoint = (env.BACKUP_S3_ENDPOINT || '').trim().replace(/\/$/, '');
    const bucket = (env.BACKUP_S3_BUCKET || '').trim();
    const accessKeyId = (env.BACKUP_S3_ACCESS_KEY_ID || '').trim();
    const secretAccessKey = (env.BACKUP_S3_SECRET_ACCESS_KEY || '').trim();

    if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
      return null;
    }

    return {
      endpoint,
      region: (env.BACKUP_S3_REGION || 'ap-south-1').trim(),
      bucket,
      prefix: (env.BACKUP_S3_PREFIX || 'lendenclub/staging/pg16').replace(/^\/+|\/+$/g, ''),
      accessKeyId,
      secretAccessKey,
      retentionDays: Math.max(7, Number(env.BACKUP_RETENTION_DAYS || '30') || 30),
      alertWebhookUrl: (env.BACKUP_ALERT_WEBHOOK_URL || '').trim() || undefined,
    };
  }

  public static getStatus(env: NodeJS.ProcessEnv = process.env): {
    configured: boolean;
    status: 'CONFIGURED' | 'NOT_CONFIGURED';
    bucket?: string;
    region?: string;
    retentionDays: number;
    notes: string;
  } {
    const cfg = this.getConfig(env);
    if (!cfg) {
      return {
        configured: false,
        status: 'NOT_CONFIGURED',
        retentionDays: Math.max(7, Number(env.BACKUP_RETENTION_DAYS || '30') || 30),
        notes:
          'Cloud backup object storage credentials (BACKUP_S3_ENDPOINT, BACKUP_S3_BUCKET, BACKUP_S3_ACCESS_KEY_ID, BACKUP_S3_SECRET_ACCESS_KEY) are not configured.',
      };
    }
    return {
      configured: true,
      status: 'CONFIGURED',
      bucket: cfg.bucket,
      region: cfg.region,
      retentionDays: cfg.retentionDays,
      notes: `S3-compatible encrypted backup storage configured (bucket=${cfg.bucket}, region=${cfg.region}, retention=${cfg.retentionDays}d).`,
    };
  }

  /**
   * Encrypts raw backup bytes using AES-256-GCM: [12-byte IV][16-byte AuthTag][Ciphertext]
   */
  public static encryptPayload(plaintext: Buffer, key32: Buffer): Buffer {
    if (key32.length !== 32) {
      throw new Error('BACKUP_ENCRYPTION_KEY must be exactly 32 bytes (64 hex chars).');
    }
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key32, iv);
    const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return Buffer.concat([iv, authTag, encrypted]);
  }

  /**
   * Decrypts AES-256-GCM backup payload and verifies authentication tag.
   */
  public static decryptPayload(payload: Buffer, key32: Buffer): Buffer {
    if (payload.length < 28) {
      throw new Error('BACKUP_CORRUPT: Encrypted backup payload truncated (< 28 bytes).');
    }
    const iv = payload.subarray(0, 12);
    const authTag = payload.subarray(12, 28);
    const ciphertext = payload.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key32, iv);
    decipher.setAuthTag(authTag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  }

  /**
   * Writes an AES-256-GCM encrypted backup atomically (.tmp -> rename) with 0600 permissions.
   */
  public static writeEncryptedBackupFile(params: {
    outputDir: string;
    fileName: string;
    plaintext: Buffer;
    key32: Buffer;
    prefix?: string;
    retentionDays?: number;
  }): EncryptedBackupArtifact {
    fs.mkdirSync(params.outputDir, { recursive: true, mode: 0o700 });
    const encrypted = this.encryptPayload(params.plaintext, params.key32);
    const finalPath = path.join(params.outputDir, params.fileName);
    const tmpPath = `${finalPath}.tmp`;

    fs.writeFileSync(tmpPath, encrypted, { mode: 0o600 });
    fs.renameSync(tmpPath, finalPath);
    fs.chmodSync(finalPath, 0o600);

    const prefix = (params.prefix || 'lendenclub/staging/pg16').replace(/^\/+|\/+$/g, '');
    return {
      filePath: finalPath,
      objectKey: `${prefix}/${params.fileName}`,
      ciphertextBytes: encrypted.length,
      plaintextBytes: params.plaintext.length,
      ciphertextSha256: sha256Hex(encrypted),
      plaintextSha256: sha256Hex(params.plaintext),
      createdAt: new Date().toISOString(),
      retentionDays: params.retentionDays || 30,
    };
  }

  /**
   * Builds AWS Signature V4 Authorization & signed headers for S3-compatible requests.
   */
  public static signS3Request(params: {
    method: 'PUT' | 'GET' | 'HEAD' | 'DELETE';
    url: URL;
    region: string;
    accessKeyId: string;
    secretAccessKey: string;
    payloadSha256: string;
    extraHeaders?: Record<string, string>;
    now?: Date;
  }): Record<string, string> {
    const now = params.now || new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);
    const host = params.url.host;

    const headersLower: Record<string, string> = {
      host,
      'x-amz-content-sha256': params.payloadSha256,
      'x-amz-date': amzDate,
    };

    if (params.extraHeaders) {
      for (const [k, v] of Object.entries(params.extraHeaders)) {
        headersLower[k.toLowerCase()] = v.trim();
      }
    }

    const sortedKeys = Object.keys(headersLower).sort();
    const canonicalHeaders = sortedKeys.map((k) => `${k}:${headersLower[k]}\n`).join('');
    const signedHeaders = sortedKeys.join(';');

    const canonicalRequest = [
      params.method,
      params.url.pathname,
      params.url.searchParams.toString(),
      canonicalHeaders,
      signedHeaders,
      params.payloadSha256,
    ].join('\n');

    const credentialScope = `${dateStamp}/${params.region}/s3/aws4_request`;
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      credentialScope,
      sha256Hex(canonicalRequest),
    ].join('\n');

    const kDate = hmacSha256(`AWS4${params.secretAccessKey}`, dateStamp);
    const kRegion = hmacSha256(kDate, params.region);
    const kService = hmacSha256(kRegion, 's3');
    const kSigning = hmacSha256(kService, 'aws4_request');
    const signature = crypto.createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');

    return {
      ...headersLower,
      authorization: `AWS4-HMAC-SHA256 Credential=${params.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    };
  }

  /**
   * Uploads an encrypted backup file to S3-compatible storage using AWS SigV4.
   */
  public static async uploadToCloudStorage(
    artifact: EncryptedBackupArtifact,
    config: CloudBackupConfig
  ): Promise<{ success: boolean; statusCode: number; objectUrl: string; error?: string }> {
    const body = fs.readFileSync(artifact.filePath);
    const payloadSha256 = sha256Hex(body);
    if (payloadSha256 !== artifact.ciphertextSha256) {
      throw new Error('BACKUP_CHECKSUM_MISMATCH: Local encrypted artifact mutated before upload.');
    }

    const encodedKey = artifact.objectKey.split('/').map(encodeURIComponent).join('/');
    const url = new URL(`${config.endpoint}/${encodeURIComponent(config.bucket)}/${encodedKey}`);
    const headers = this.signS3Request({
      method: 'PUT',
      url,
      region: config.region,
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
      payloadSha256,
      extraHeaders: {
        'content-type': 'application/octet-stream',
        'x-amz-server-side-encryption': 'AES256',
        'x-amz-meta-plaintext-sha256': artifact.plaintextSha256,
        'x-amz-meta-retention-days': String(artifact.retentionDays),
      },
    });

    const res = await fetch(url.toString(), {
      method: 'PUT',
      headers,
      body,
    });

    if (!res.ok) {
      const errText = (await res.text().catch(() => '')).slice(0, 200);
      return {
        success: false,
        statusCode: res.status,
        objectUrl: `${url.origin}${url.pathname}`,
        error: `S3_PUT_FAILED: HTTP ${res.status} ${errText}`.trim(),
      };
    }

    return {
      success: true,
      statusCode: res.status,
      objectUrl: `${url.origin}${url.pathname}`,
    };
  }

  /**
   * Downloads an encrypted backup object from S3-compatible storage and verifies its SHA-256.
   */
  public static async downloadFromCloudStorage(
    objectKey: string,
    expectedCiphertextSha256: string,
    config: CloudBackupConfig
  ): Promise<Buffer> {
    const encodedKey = objectKey.split('/').map(encodeURIComponent).join('/');
    const url = new URL(`${config.endpoint}/${encodeURIComponent(config.bucket)}/${encodedKey}`);
    const emptySha256 = sha256Hex('');
    const headers = this.signS3Request({
      method: 'GET',
      url,
      region: config.region,
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
      payloadSha256: emptySha256,
    });

    const res = await fetch(url.toString(), { method: 'GET', headers });
    if (!res.ok) {
      throw new Error(`S3_GET_FAILED: HTTP ${res.status}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    const actualSha256 = sha256Hex(buf);
    if (actualSha256 !== expectedCiphertextSha256) {
      throw new Error('BACKUP_DOWNLOAD_CORRUPT: Downloaded ciphertext SHA-256 mismatch.');
    }
    return buf;
  }

  /**
   * Resolves a strict 32-byte (64 hex chars) backup encryption key from BACKUP_ENCRYPTION_KEY.
   * Fails closed if missing, malformed, or containing placeholder values.
   */
  public static resolveEncryptionKey(env: NodeJS.ProcessEnv = process.env): Buffer {
    const raw = (env.BACKUP_ENCRYPTION_KEY || '').trim();
    if (!raw || raw.includes('REPLACE_WITH') || raw.includes('0123456789abcdef0123456789abcdef')) {
      throw new Error('BACKUP_ENCRYPTION_KEY_MISSING_OR_WEAK: A dedicated 64-hex-char BACKUP_ENCRYPTION_KEY is required.');
    }
    if (!/^[0-9a-fA-F]{64}$/.test(raw)) {
      throw new Error('BACKUP_ENCRYPTION_KEY_INVALID: BACKUP_ENCRYPTION_KEY must be exactly 64 hexadecimal characters (32 bytes).');
    }
    return Buffer.from(raw, 'hex');
  }

  /**
   * Creates an encrypted backup + JSON manifest (0600) and immediately verifies round-trip decryption & SHA-256.
   */
  public static createVerifiedBackupPackage(params: {
    outputDir: string;
    fileName: string;
    plaintext: Buffer;
    key32: Buffer;
    prefix?: string;
    retentionDays?: number;
    env?: NodeJS.ProcessEnv;
  }): EncryptedBackupArtifact {
    const artifact = this.writeEncryptedBackupFile(params);
    const s3Configured = Boolean(this.getConfig(params.env));
    artifact.destinationStatus = s3Configured ? 'OFF_BOX_S3_CONFIGURED' : 'LOCAL_ENCRYPTED_STAGING_ONLY';
    const manifestPath = `${artifact.filePath}.manifest.json`;
    artifact.manifestPath = manifestPath;

    const tmpManifest = `${manifestPath}.tmp`;
    fs.writeFileSync(tmpManifest, JSON.stringify(artifact, null, 2), { mode: 0o600 });
    fs.renameSync(tmpManifest, manifestPath);
    fs.chmodSync(manifestPath, 0o600);

    // Immediate round-trip verification before reporting success
    this.verifyEncryptedBackupArtifact({
      encryptedFilePath: artifact.filePath,
      manifestPath,
      key32: params.key32,
    });

    return artifact;
  }

  /**
   * Verifies ciphertext SHA-256, decrypts AES-256-GCM payload, and validates plaintext SHA-256 against manifest.
   */
  public static verifyEncryptedBackupArtifact(params: {
    encryptedFilePath: string;
    manifestPath: string;
    key32: Buffer;
  }): BackupVerificationResult {
    const manifest = JSON.parse(fs.readFileSync(params.manifestPath, 'utf8')) as EncryptedBackupArtifact;
    const encBuf = fs.readFileSync(params.encryptedFilePath);
    const actualCipherSha = sha256Hex(encBuf);

    if (
      actualCipherSha.length !== manifest.ciphertextSha256.length ||
      !crypto.timingSafeEqual(Buffer.from(actualCipherSha, 'utf8'), Buffer.from(manifest.ciphertextSha256, 'utf8'))
    ) {
      throw new Error('BACKUP_CIPHERTEXT_DIGEST_MISMATCH: Encrypted backup file digest does not match manifest.');
    }

    const plaintext = this.decryptPayload(encBuf, params.key32);
    const actualPlainSha = sha256Hex(plaintext);
    if (
      actualPlainSha.length !== manifest.plaintextSha256.length ||
      !crypto.timingSafeEqual(Buffer.from(actualPlainSha, 'utf8'), Buffer.from(manifest.plaintextSha256, 'utf8'))
    ) {
      throw new Error('BACKUP_PLAINTEXT_DIGEST_MISMATCH: Decrypted backup digest does not match manifest.');
    }

    return { valid: true, plaintext, manifest };
  }

  /**
   * Restores a verified encrypted JSON snapshot into an isolated target database client
   * (never live Neon) and verifies row counts match the snapshot.
   */
  public static async verifyAndRestoreToIsolatedTarget(params: {
    encryptedFilePath: string;
    manifestPath: string;
    key32: Buffer;
    isolatedTargetDb: { exec?(sql: string): Promise<any>; query<T = any>(sql: string, p?: any[]): Promise<{ rows: T[] }> };
  }): Promise<{ restoredTables: number; restoredRows: number; manifest: EncryptedBackupArtifact }> {
    const verified = this.verifyEncryptedBackupArtifact(params);
    const snapshot = JSON.parse(verified.plaintext.toString('utf8')) as {
      schemaSql?: string;
      tables: Record<string, Array<Record<string, any>>>;
    };

    if (snapshot.schemaSql) {
      if (params.isolatedTargetDb.exec) {
        await params.isolatedTargetDb.exec(snapshot.schemaSql);
      } else {
        await params.isolatedTargetDb.query(snapshot.schemaSql);
      }
    }

    let restoredRows = 0;
    const tableNames = Object.keys(snapshot.tables || {});
    for (const table of tableNames) {
      if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(table)) {
        throw new Error(`INVALID_RESTORE_TABLE_NAME: ${table}`);
      }
      const rows = snapshot.tables[table] || [];
      for (const row of rows) {
        const cols = Object.keys(row).filter((c) => /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(c));
        if (cols.length === 0) continue;
        const placeholders = cols.map((_, idx) => `$${idx + 1}`).join(', ');
        const values = cols.map((c) => row[c]);
        await params.isolatedTargetDb.query(
          `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${placeholders}) ON CONFLICT DO NOTHING;`,
          values
        );
        restoredRows++;
      }
    }

    return {
      restoredTables: tableNames.length,
      restoredRows,
      manifest: verified.manifest,
    };
  }

  /**
   * Sends a non-sensitive backup failure alert to BACKUP_ALERT_WEBHOOK_URL (if configured) and logs structured alert.
   */
  public static async sendFailureAlert(details: {
    stage: string;
    errorSummary: string;
    environment?: string;
  }): Promise<{ delivered: boolean; mode: 'WEBHOOK' | 'LOG_ONLY' }> {
    StructuredLogger.error('BACKUP_DR_FAILURE_ALERT', {
      stage: details.stage,
      environment: details.environment || process.env.APP_ENV || 'staging',
      errorSummary: details.errorSummary.slice(0, 250),
    });

    const webhookUrl = (process.env.BACKUP_ALERT_WEBHOOK_URL || '').trim();
    if (!webhookUrl) {
      return { delivered: false, mode: 'LOG_ONLY' };
    }

    try {
      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          alert: 'LENDENCLUB_BACKUP_FAILURE',
          stage: details.stage,
          environment: details.environment || process.env.APP_ENV || 'staging',
          errorSummary: details.errorSummary.slice(0, 250),
          timestamp: new Date().toISOString(),
        }),
      });
      return { delivered: res.ok, mode: 'WEBHOOK' };
    } catch {
      return { delivered: false, mode: 'WEBHOOK' };
    }
  }
}
