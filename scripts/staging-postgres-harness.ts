// =============================================================================
// Standalone PostgreSQL 16.15 Staging Harness
// Launches genuine native multi-process PostgreSQL 16.15 (postgres, initdb, pg_ctl)
// Enforces persistent data volume & least-privilege role separation:
//   - lendenclub_migrator : schema owner (DDL migrations only)
//   - lendenclub_app      : runtime DML only (never superuser)
// =============================================================================

import EmbeddedPostgres from 'embedded-postgres';
import { Client } from 'pg';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export interface StagingPostgresConfig {
  host: string;
  port: number;
  database: string;
  superuser: string;
  superuserPassword: string;
  migratorUser: string;
  migratorPassword: string;
  appUser: string;
  appPassword: string;
  dataDir: string;
  migratorUrl: string;
  appUrl: string;
  superuserUrl: string;
}

export class StagingPostgresHarness {
  private pg: EmbeddedPostgres;
  public readonly config: StagingPostgresConfig;
  private started = false;

  constructor(options?: { port?: number; dataDir?: string; database?: string }) {
    const port = options?.port || Number(process.env.STAGING_PG_PORT || 5433);
    const database = options?.database || 'lendenclub_staging';
    const dataDir = options?.dataDir || path.join(process.cwd(), '.staging-pg16-data');

    const superuser = 'postgres_bootstrap';
    const superuserPassword =
      process.env.POSTGRES_SUPERUSER_PASSWORD || crypto.randomBytes(16).toString('hex');
    const migratorUser = 'lendenclub_migrator';
    const migratorPassword =
      process.env.PG_MIGRATOR_PASSWORD || crypto.randomBytes(16).toString('hex');
    const appUser = 'lendenclub_app';
    const appPassword = process.env.PG_APP_PASSWORD || crypto.randomBytes(16).toString('hex');

    this.config = {
      host: '127.0.0.1',
      port,
      database,
      superuser,
      superuserPassword,
      migratorUser,
      migratorPassword,
      appUser,
      appPassword,
      dataDir,
      superuserUrl: `postgresql://${superuser}:${superuserPassword}@127.0.0.1:${port}/${database}`,
      migratorUrl: `postgresql://${migratorUser}:${migratorPassword}@127.0.0.1:${port}/${database}`,
      appUrl: `postgresql://${appUser}:${appPassword}@127.0.0.1:${port}/${database}`,
    };

    this.pg = new EmbeddedPostgres({
      databaseDir: dataDir,
      user: superuser,
      password: superuserPassword,
      port,
      persistent: true,
    });
  }

  public async start(freshInit = false): Promise<string> {
    if (freshInit && fs.existsSync(this.config.dataDir)) {
      fs.rmSync(this.config.dataDir, { recursive: true, force: true });
    }

    if (!fs.existsSync(path.join(this.config.dataDir, 'PG_VERSION'))) {
      await this.pg.initialise();
    }

    await this.pg.start();
    this.started = true;

    // Bootstrap target database & least-privilege roles
    const adminClient = new Client({
      host: this.config.host,
      port: this.config.port,
      user: this.config.superuser,
      password: this.config.superuserPassword,
      database: 'postgres',
    });
    await adminClient.connect();

    const verRes = await adminClient.query<{ version: string }>('SELECT version();');
    const pgVersion = verRes.rows[0].version;

    // Create roles (idempotent)
    await adminClient.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = '${this.config.migratorUser}') THEN
          CREATE ROLE ${this.config.migratorUser} LOGIN PASSWORD '${this.config.migratorPassword}' NOSUPERUSER NOCREATEDB NOCREATEROLE;
        ELSE
          ALTER ROLE ${this.config.migratorUser} WITH PASSWORD '${this.config.migratorPassword}';
        END IF;
        IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = '${this.config.appUser}') THEN
          CREATE ROLE ${this.config.appUser} LOGIN PASSWORD '${this.config.appPassword}' NOSUPERUSER NOCREATEDB NOCREATEROLE;
        ELSE
          ALTER ROLE ${this.config.appUser} WITH PASSWORD '${this.config.appPassword}';
        END IF;
      END $$;
    `);

    const dbExists = await adminClient.query(
      'SELECT 1 FROM pg_database WHERE datname = $1;',
      [this.config.database]
    );
    if (dbExists.rows.length === 0) {
      await adminClient.query(`CREATE DATABASE ${this.config.database};`);
    }
    await adminClient.end();

    await this.configureLeastPrivilegeOnDatabase(this.config.database);
    return pgVersion;
  }

  public async configureLeastPrivilegeOnDatabase(dbName: string): Promise<void> {
    const dbAdmin = new Client({
      host: this.config.host,
      port: this.config.port,
      user: this.config.superuser,
      password: this.config.superuserPassword,
      database: dbName,
    });
    await dbAdmin.connect();

    await dbAdmin.query(`
      REVOKE CREATE ON SCHEMA public FROM PUBLIC;
      GRANT CONNECT, TEMP ON DATABASE ${dbName} TO ${this.config.migratorUser};
      GRANT USAGE, CREATE ON SCHEMA public TO ${this.config.migratorUser};
      ALTER SCHEMA public OWNER TO ${this.config.migratorUser};

      GRANT CONNECT ON DATABASE ${dbName} TO ${this.config.appUser};
      GRANT USAGE ON SCHEMA public TO ${this.config.appUser};

      ALTER DEFAULT PRIVILEGES FOR ROLE ${this.config.migratorUser} IN SCHEMA public
        GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${this.config.appUser};
      ALTER DEFAULT PRIVILEGES FOR ROLE ${this.config.migratorUser} IN SCHEMA public
        GRANT USAGE, SELECT ON SEQUENCES TO ${this.config.appUser};
    `);

    // Also grant DML on any already-existing tables/sequences
    await dbAdmin.query(`
      GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${this.config.appUser};
      GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${this.config.appUser};
    `);

    await dbAdmin.end();
  }

  public async recreateDatabase(dbName: string): Promise<{ migratorUrl: string; appUrl: string; superuserUrl: string }> {
    const adminClient = new Client({
      host: this.config.host,
      port: this.config.port,
      user: this.config.superuser,
      password: this.config.superuserPassword,
      database: 'postgres',
    });
    await adminClient.connect();
    await adminClient.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid();`,
      [dbName]
    );
    await adminClient.query(`DROP DATABASE IF EXISTS ${dbName};`);
    await adminClient.query(`CREATE DATABASE ${dbName};`);
    await adminClient.end();

    await this.configureLeastPrivilegeOnDatabase(dbName);
    return {
      migratorUrl: `postgresql://${this.config.migratorUser}:${this.config.migratorPassword}@127.0.0.1:${this.config.port}/${dbName}`,
      appUrl: `postgresql://${this.config.appUser}:${this.config.appPassword}@127.0.0.1:${this.config.port}/${dbName}`,
      superuserUrl: `postgresql://${this.config.superuser}:${this.config.superuserPassword}@127.0.0.1:${this.config.port}/${dbName}`,
    };
  }

  public async stop(): Promise<void> {
    if (this.started) {
      await this.pg.stop();
      this.started = false;
    }
  }
}
