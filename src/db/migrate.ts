// =============================================================================
// PostgreSQL Migration Runner: Version-Controlled Schema Migrations
// Validates file order, computes SHA-256 checksums, and executes inside transactions
// Supports: Live PostgreSQL (pg Pool/Client) and Embedded WebAssembly PostgreSQL (PGlite)
// =============================================================================

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { StructuredLogger } from '@/lib/infra/structured-logger';

export interface MigrationClient {
  query<T = any>(sql: string, params?: any[]): Promise<{ rows: T[] }>;
  exec?(sql: string): Promise<any>;
}

export interface MigrationRecord {
  version: string;
  name: string;
  checksum: string;
  applied_at: Date;
}

export class MigrationRunner {
  private client: MigrationClient;
  private migrationsDir: string;

  constructor(client: MigrationClient, migrationsDir?: string) {
    this.client = client;
    this.migrationsDir = migrationsDir || path.join(__dirname, 'migrations');
  }

  /**
   * Initializes the schema_migrations tracking table if it does not exist
   */
  public async initMigrationTable(): Promise<void> {
    const ddl = `
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version VARCHAR(50) PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        checksum VARCHAR(64) NOT NULL,
        applied_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `;
    if (this.client.exec) {
      await this.client.exec(ddl);
    } else {
      await this.client.query(ddl);
    }
  }

  /**
   * Runs all pending SQL migrations in ascending numerical order
   */
  public async migrate(): Promise<string[]> {
    await this.initMigrationTable();

    // Query already applied migrations
    const appliedRes = await this.client.query<MigrationRecord>(
      'SELECT version, checksum FROM schema_migrations ORDER BY version ASC;'
    );
    const appliedMap = new Map<string, string>();
    for (const row of appliedRes.rows) {
      appliedMap.set(row.version, row.checksum);
    }

    // Read all migration files
    const files = fs.readdirSync(this.migrationsDir)
      .filter(f => f.endsWith('.sql'))
      .sort();

    const appliedThisRun: string[] = [];

    for (const file of files) {
      const match = file.match(/^(\d+)_(.+)\.sql$/);
      if (!match) continue;

      const version = match[1];
      const name = match[2];
      const filePath = path.join(this.migrationsDir, file);
      const sqlContent = fs.readFileSync(filePath, 'utf-8');
      const checksum = crypto.createHash('sha256').update(sqlContent).digest('hex');

      if (appliedMap.has(version)) {
        const existingChecksum = appliedMap.get(version);
        if (existingChecksum !== checksum) {
          throw new Error(
            `Migration checksum mismatch for version ${version} (${file})! ` +
            `Expected ${existingChecksum}, calculated ${checksum}. ` +
            `Applied migrations must never be altered.`
          );
        }
        continue; // Already applied cleanly
      }

      StructuredLogger.info(`Applying migration ${file}...`);
      try {
        if (this.client.exec) {
          await this.client.exec('BEGIN;');
          await this.client.exec(sqlContent);
          await this.client.query(
            'INSERT INTO schema_migrations (version, name, checksum) VALUES ($1, $2, $3);',
            [version, name, checksum]
          );
          await this.client.exec('COMMIT;');
        } else {
          await this.client.query('BEGIN;');
          await this.client.query(sqlContent);
          await this.client.query(
            'INSERT INTO schema_migrations (version, name, checksum) VALUES ($1, $2, $3);',
            [version, name, checksum]
          );
          await this.client.query('COMMIT;');
        }
        appliedThisRun.push(file);
        StructuredLogger.info(`Successfully applied ${file}.`);
      } catch (err) {
        if (this.client.exec) {
          await this.client.exec('ROLLBACK;');
        } else {
          await this.client.query('ROLLBACK;');
        }
        console.error(`Failed to apply migration ${file}:`, err);
        throw err;
      }
    }

    return appliedThisRun;
  }
}
