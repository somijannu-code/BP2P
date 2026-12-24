// Phase 93: one made-up entry per sanctions list, for throwaway databases only (in-memory tests, local browser tests).
// Screening refuses to clear anyone against an empty list, so a test that is not about lists needs something loaded.
// Never for a shared database: there, invented lists would let real customers pass.
import crypto from 'crypto';
import { PGlite } from '@electric-sql/pglite';

export const SYNTHETIC_LISTS = ['UNSC_1267', 'UNSC_1988', 'UNSC_1718', 'MHA_UAPA'];

function throwaway(db: any): boolean {
  if (db.engineType === 'pglite_wasm') return true;
  if (db.engineType !== 'standalone_postgresql') return db instanceof PGlite;
  try { return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(String(process.env.DATABASE_URL)).hostname); } catch { return false; }
}

/** Fills only the lists that have no entries. */
export async function loadSyntheticSanctionsLists(db: any): Promise<void> {
  if (!throwaway(db)) throw new Error('REFUSED: synthetic sanctions lists are only for a throwaway database on this machine.');
  for (const code of SYNTHETIC_LISTS) {
    if ((await db.query(`SELECT 1 FROM aml_sanctions_entries WHERE source_code = $1 LIMIT 1;`, [code])).rows.length) continue;
    const name = `SYNTHETIC LISTENTRY ${code.replace('_', ' ')}`;
    await db.query(
      `INSERT INTO aml_sanctions_entries (source_code, list_type, reference_number, entity_type, primary_name, normalized_names, list_version)
       VALUES ($1, 'Synthetic', $2, 'ENTITY', $3::text, ARRAY[$3::text], 'SYNTHETIC');`, [code, `SYNTHETIC-${code}`, name]);
    await db.query(
      `UPDATE aml_screening_sources SET sha256_checksum = $2, refresh_status = 'ACTIVE', last_refreshed_at = CURRENT_TIMESTAMP WHERE source_code = $1;`,
      [code, crypto.createHash('sha256').update(name).digest('hex')]);
  }
}
