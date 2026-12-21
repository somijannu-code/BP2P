// =============================================================================
// Phase 78: re-encrypt stored servicing evidence under the currently configured vault key.
//
// Used by the owner-run script scripts/ops/vault-rekey.ts (and by tests). For every evidence
// object it finds the key that opens it — the current key first, then each candidate (the
// previous key, ENCRYPTION_MASTER_KEY, the old built-in development key) — checks the file's
// SHA-256 against the stored digest, and re-encrypts it under the current key, one transaction
// per object with the row locked. Objects already labelled with the current key are skipped, so
// running it again changes nothing. Dry-run (apply=false) changes nothing at all.
// Secrets are never logged or returned; the result holds counts only.
// =============================================================================
import crypto from 'crypto';
import type { DatabaseClient } from '@/db/client';
import { DocumentVaultService } from './document-vault';
import {
  buildEvidenceAad,
  deriveServicingEvidenceKey,
  servicingEvidenceKeyVersion,
} from '@/lib/servicing/evidence-storage';

export interface RekeyResult {
  mode: 'DRY_RUN' | 'APPLIED';
  objectsExamined: number;
  alreadyOnCurrentKey: number;
  openedWithCurrentKeyRelabelled: number;
  reEncryptedFromPreviousKey: number;
  undecryptable: number;
  digestMismatch: number;
}

interface Candidate {
  label: string;
  key: Buffer;
}

function tryOpen(row: any, key: Buffer): Buffer | null {
  try {
    const aad = buildEvidenceAad(
      String(row.evidence_document_uri),
      BigInt(row.agreement_id),
      BigInt(row.installment_id),
      Number(row.version)
    );
    return DocumentVaultService.decryptPayload(
      {
        ciphertext: Buffer.from(row.encrypted_payload),
        iv: Buffer.from(row.encryption_iv),
        authTag: Buffer.from(row.encryption_auth_tag),
      },
      key,
      aad
    );
  } catch {
    return null;
  }
}

/**
 * @param targetSecret the secret the application now uses for servicing evidence
 * @param candidateSecrets secrets that may have been used before (order: most likely first)
 */
export async function rekeyServicingEvidence(
  db: DatabaseClient,
  opts: { apply: boolean; targetSecret: string; candidateSecrets: string[] }
): Promise<RekeyResult> {
  const targetKey = deriveServicingEvidenceKey(opts.targetSecret);
  const targetVersion = servicingEvidenceKeyVersion(opts.targetSecret);
  const candidates: Candidate[] = [...new Set(opts.candidateSecrets.filter((s) => s && s !== opts.targetSecret))].map(
    (s, i) => ({ label: `candidate-${i + 1}`, key: deriveServicingEvidenceKey(s) })
  );

  const result: RekeyResult = {
    mode: opts.apply ? 'APPLIED' : 'DRY_RUN',
    objectsExamined: 0,
    alreadyOnCurrentKey: 0,
    openedWithCurrentKeyRelabelled: 0,
    reEncryptedFromPreviousKey: 0,
    undecryptable: 0,
    digestMismatch: 0,
  };

  const ids = (await db.query<{ id: string | number }>(`SELECT id FROM p2p_servicing_evidence_objects ORDER BY id;`)).rows.map((r) =>
    String(r.id)
  );

  for (const id of ids) {
    result.objectsExamined++;
    await db.query('BEGIN;');
    try {
      const row = (
        await db.query<any>(
          `SELECT id, evidence_document_uri, agreement_id, installment_id, version, raw_bytes_sha256,
                  encrypted_payload, encryption_iv, encryption_auth_tag, encryption_key_version
             FROM p2p_servicing_evidence_objects WHERE id = $1 FOR UPDATE;`,
          [id]
        )
      ).rows[0];
      if (!row) {
        await db.query('ROLLBACK;');
        continue;
      }
      if (String(row.encryption_key_version) === targetVersion) {
        result.alreadyOnCurrentKey++;
        await db.query('ROLLBACK;');
        continue;
      }

      let plain = tryOpen(row, targetKey);
      let openedWithCurrent = plain !== null;
      if (!plain) {
        for (const c of candidates) {
          plain = tryOpen(row, c.key);
          if (plain) break;
        }
        openedWithCurrent = false;
      }
      if (!plain) {
        result.undecryptable++;
        await db.query('ROLLBACK;');
        continue;
      }
      const digest = crypto.createHash('sha256').update(plain).digest('hex');
      if (digest !== String(row.raw_bytes_sha256).toLowerCase()) {
        result.digestMismatch++;
        await db.query('ROLLBACK;');
        continue;
      }

      if (openedWithCurrent) result.openedWithCurrentKeyRelabelled++;
      else result.reEncryptedFromPreviousKey++;

      if (!opts.apply) {
        await db.query('ROLLBACK;');
        continue;
      }
      if (openedWithCurrent) {
        await db.query(`UPDATE p2p_servicing_evidence_objects SET encryption_key_version = $1 WHERE id = $2;`, [targetVersion, id]);
      } else {
        const aad = buildEvidenceAad(
          String(row.evidence_document_uri),
          BigInt(row.agreement_id),
          BigInt(row.installment_id),
          Number(row.version)
        );
        const env = DocumentVaultService.encryptPayload(plain, targetKey, aad);
        await db.query(
          `UPDATE p2p_servicing_evidence_objects
              SET encrypted_payload = $1::bytea, encryption_iv = $2::bytea, encryption_auth_tag = $3::bytea,
                  encryption_key_version = $4
            WHERE id = $5;`,
          [env.ciphertext, env.iv, env.authTag, targetVersion, id]
        );
      }
      await db.query('COMMIT;');
    } catch (e) {
      await db.query('ROLLBACK;').catch(() => undefined);
      throw e;
    }
  }
  return result;
}
