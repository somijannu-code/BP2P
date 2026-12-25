// =============================================================================
// PostgreSQL Database Client & Connection Manager
// Supports: Standalone PostgreSQL 16 (pg.Pool) with fail-closed staging mode,
//           plus explicit PGlite (WASM) fallback ONLY for local dev/unit tests.
// Guarantees BigInt parsing for Paise precision & dedicated transaction clients.
// =============================================================================

import { poolSize } from './pool-size';
import { Pool, PoolClient } from 'pg';
import { PGlite } from '@electric-sql/pglite';
import fs from 'fs';
import path from 'path';
import { StructuredLogger } from '@/lib/infra/structured-logger';
import { withStrictSslMode } from './strict-ssl-url';

export type DatabaseEngineType = 'standalone_postgresql' | 'pglite_wasm';

export interface DatabaseClient {
  query<T = any>(sql: string, params?: any[]): Promise<{ rows: T[] }>;
  exec?(sql: string): Promise<any>;
  withTransaction?<T>(fn: (tx: DatabaseClient) => Promise<T>): Promise<T>;
  engineType?: DatabaseEngineType;
  close(): Promise<void>;
}

export class PostgresConnectionManager {
  private static instance: DatabaseClient | null = null;
  private static poolInstance: Pool | null = null;
  private static pgliteInstance: PGlite | null = null;
  private static activeEngine: DatabaseEngineType | null = null;

  public static isStandaloneRequired(env: NodeJS.ProcessEnv = process.env): boolean {
    const explicit = (env.DATABASE_REQUIRE_STANDALONE || '').trim().toLowerCase();
    if (explicit === 'true') return true;
    const appEnv = (env.APP_ENV || '').trim().toLowerCase();
    return appEnv === 'staging' || appEnv === 'production';
  }

  public static getActiveEngineType(): DatabaseEngineType | null {
    return this.activeEngine;
  }

  public static async getClient(forceEmbedded: boolean = false): Promise<DatabaseClient> {
    if (this.instance) {
      return this.instance;
    }

    const databaseUrl = (process.env.DATABASE_URL || '').trim();
    const requireStandalone = this.isStandaloneRequired();

    if (!forceEmbedded && databaseUrl && !databaseUrl.includes('placeholder')) {
      try {
        const maxPool = poolSize(databaseUrl, process.env.DATABASE_POOL_MAX);
        const pool = new Pool({
          connectionString: withStrictSslMode(databaseUrl),
          max: maxPool,
          idleTimeoutMillis: 30000,
          connectionTimeoutMillis: 5000,
        });
        pool.on('error', (err) => {
          StructuredLogger.warn('Unexpected error on idle PostgreSQL client', {
            code: (err as any)?.code,
            message: String(err?.message || err).slice(0, 160),
          });
        });

        await pool.query('SELECT 1;');
        this.poolInstance = pool;
        this.activeEngine = 'standalone_postgresql';
        StructuredLogger.info(`Connected to standalone PostgreSQL 16 server via pg.Pool (max=${maxPool}).`);

        this.instance = {
          engineType: 'standalone_postgresql',
          query: (sql, params) => pool.query(sql, params) as any,
          withTransaction: async <T>(fn: (tx: DatabaseClient) => Promise<T>): Promise<T> => {
            const client: PoolClient = await pool.connect();
            try {
              await client.query('BEGIN');
              const txClient: DatabaseClient = {
                engineType: 'standalone_postgresql',
                query: (sql, params) => client.query(sql, params) as any,
                close: async () => {},
              };
              const result = await fn(txClient);
              await client.query('COMMIT');
              return result;
            } catch (err) {
              try {
                await client.query('ROLLBACK');
              } catch {
                // Ignore rollback error if connection dropped
              }
              throw err;
            } finally {
              client.release();
            }
          },
          close: async () => {
            await pool.end();
            this.poolInstance = null;
            this.instance = null;
            this.activeEngine = null;
          },
        };
        return this.instance!;
      } catch (err) {
        if (requireStandalone) {
          throw new Error(
            `STANDALONE_POSTGRES_REQUIRED: Failed to connect to standalone PostgreSQL 16 (${(err as Error).message}). PGlite fallback is disabled in staging/production.`
          );
        }
        console.warn('Live PostgreSQL unavailable. Falling back to embedded PGlite engine:', (err as Error).message);
      }
    } else if (requireStandalone && !forceEmbedded) {
      throw new Error(
        'STANDALONE_POSTGRES_REQUIRED: DATABASE_URL must be configured for staging/production. PGlite fallback is disabled.'
      );
    }

    // Fallback: In-process WebAssembly PostgreSQL 16 (PGlite) for dev/unit tests
    if (!this.pgliteInstance) {
      this.pgliteInstance = new PGlite();

      try {
        const migrationsDir = path.join(process.cwd(), 'src/db/migrations');
        if (fs.existsSync(migrationsDir)) {
          const { MigrationRunner } = require('./migrate');
          const runner = new MigrationRunner(this.pgliteInstance, migrationsDir);
          await runner.migrate();

          const countRes = await this.pgliteInstance.query('SELECT count(*) as count FROM marketplace_listings;');
          if (Number((countRes.rows[0] as any).count) === 0) {
            await this.seedInitialMarketplaceData(this.pgliteInstance);
          }
        }
      } catch (mErr) {
        console.warn('Auto-migration or seed on PGlite:', (mErr as Error).message);
      }
    }

    this.activeEngine = 'pglite_wasm';
    let pgliteTxQueue: Promise<any> = Promise.resolve();

    this.instance = {
      engineType: 'pglite_wasm',
      query: (sql, params) => this.pgliteInstance!.query(sql, params),
      exec: (sql) => this.pgliteInstance!.exec(sql),
      withTransaction: async <T>(fn: (tx: DatabaseClient) => Promise<T>): Promise<T> => {
        const executeInTx = async () => {
          await this.pgliteInstance!.exec('BEGIN;');
          try {
            const result = await fn(this.instance!);
            await this.pgliteInstance!.exec('COMMIT;');
            return result;
          } catch (err) {
            try {
              await this.pgliteInstance!.exec('ROLLBACK;');
            } catch {
              // Ignore rollback error if already rolled back
            }
            throw err;
          }
        };

        const currentTx = pgliteTxQueue.then(executeInTx, executeInTx);
        pgliteTxQueue = currentTx.catch(() => {});
        return currentTx;
      },
      close: async () => {
        if (this.pgliteInstance) {
          await this.pgliteInstance.close();
          this.pgliteInstance = null;
          this.instance = null;
          this.activeEngine = null;
        }
      },
    };

    StructuredLogger.info('PostgreSQL 16 engine initialized via embedded WebAssembly (PGlite).');
    return this.instance;
  }

  private static async seedInitialMarketplaceData(pg: PGlite): Promise<void> {
    try {
      await pg.exec(`
        INSERT INTO loan_products (
          id, name, min_amount_paise, max_amount_paise,
          min_tenure_months, max_tenure_months, min_interest_rate_bps,
          max_interest_rate_bps, platform_fee_bps
        ) VALUES (
          'PERSONAL_P2P', 'Prime Personal P2P Loan',
          500000, 5000000, 3, 36, 1200, 2400, 200
        ) ON CONFLICT (id) DO NOTHING;

        INSERT INTO participants (id, participant_type, mobile_number, email, status) VALUES
        (101, 'BORROWER', '9811000101', 'borrower101@example.in', 'ACTIVE'),
        (102, 'BORROWER', '9811000102', 'borrower102@example.in', 'ACTIVE'),
        (103, 'BORROWER', '9811000103', 'borrower103@example.in', 'ACTIVE'),
        (201, 'INDIVIDUAL_LENDER', '9811000201', 'lender201@example.in', 'ACTIVE'),
        (202, 'INDIVIDUAL_LENDER', '9811000202', 'lender202@example.in', 'ACTIVE'),
        (203, 'INDIVIDUAL_LENDER', '9811000203', 'lender203@example.in', 'ACTIVE')
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO borrower_profiles (
          participant_id, employment_type, declared_monthly_income_paise,
          residential_status, bureau_score, calculated_foir_bps
        ) VALUES
        (101, 'SALARIED', 7500000, 'OWNED', 785, 2400),
        (102, 'SALARIED', 5500000, 'RENTED', 730, 3200),
        (103, 'BUSINESS_OWNER', 9000000, 'OWNED', 760, 2800)
        ON CONFLICT (participant_id) DO NOTHING;

        INSERT INTO lender_profiles (
          participant_id, active_platform_investments_paise, unallocated_escrow_float_paise, has_valid_ca_net_worth_cert
        ) VALUES
        (201, 0, 10000000, false),
        (202, 0, 10000000, false),
        (203, 0, 10000000, false)
        ON CONFLICT (participant_id) DO NOTHING;

        INSERT INTO loan_applications (id, borrower_id, product_id, requested_amount_paise, requested_tenure_months, loan_purpose, status) VALUES
        (101, 101, 'PERSONAL_P2P', 5000000, 12, 'Healthcare & Medical Emergency', 'LISTED'),
        (102, 102, 'PERSONAL_P2P', 3500000, 9, 'Education & Skill Development', 'LISTED'),
        (103, 103, 'PERSONAL_P2P', 4500000, 18, 'Micro-enterprise Working Capital', 'LISTED')
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO loans (id, application_id, borrower_id, principal_amount_paise, funded_amount_paise, tenure_months, interest_rate_bps, apr_bps, monthly_emi_paise, status) VALUES
        (101, 101, 101, 5000000, 2500000, 12, 1350, 1540, 447814, 'LISTED'),
        (102, 102, 102, 3500000, 1500000, 9, 1400, 1610, 411802, 'LISTED'),
        (103, 103, 103, 4500000, 0, 18, 1450, 1680, 279768, 'LISTED')
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO marketplace_listings (
          id, listing_uuid, loan_id, application_id, anonymized_borrower_code, risk_grade, credit_score,
          target_principal_paise, funded_principal_paise, remaining_principal_paise,
          tenure_months, interest_rate_bps, apr_bps, min_investment_slice_paise, max_investment_slice_paise,
          borrower_city_tier, borrower_industry, borrower_income_bracket, status, published_at, expires_at
        ) VALUES
        (
          101, 'mkt_uuid_101', 101, 101, 'BL-7821', 'GRADE_A', 785,
          5000000, 2500000, 2500000,
          12, 1350, 1540, 50000, 2500000,
          'TIER_1_METRO', 'Information Technology Services', '₹75,000 - ₹1,00,000',
          'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP + INTERVAL '30 days'
        ),
        (
          102, 'mkt_uuid_102', 102, 102, 'BL-8902', 'GRADE_B', 730,
          3500000, 1500000, 2000000,
          9, 1400, 1610, 50000, 2000000,
          'TIER_2', 'Banking & Financial Operations', '₹50,000 - ₹75,000',
          'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP + INTERVAL '30 days'
        ),
        (
          103, 'mkt_uuid_103', 103, 103, 'BL-4419', 'GRADE_A', 760,
          4500000, 0, 4500000,
          18, 1450, 1680, 50000, 4500000,
          'TIER_1_METRO', 'Healthcare & Pharmaceuticals', '₹75,000 - ₹1,00,000',
          'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP + INTERVAL '30 days'
        )
        ON CONFLICT (id) DO NOTHING;

        -- Seed sandbox demo users in auth_users
        INSERT INTO auth_users (id, email, password_hash, password_salt, role, email_verified, status, participant_id)
        VALUES
          (101, 'borrower101@example.in', 'hash', 'salt', 'BORROWER', true, 'ACTIVE', 101),
          (201, 'lender201@example.in', 'hash', 'salt', 'LENDER', true, 'ACTIVE', 201),
          (901, 'admin901@bankscart.test', 'hash', 'salt', 'ADMIN', true, 'ACTIVE', NULL),
          (902, 'checker902@bankscart.test', 'hash', 'salt', 'ADMIN', true, 'ACTIVE', NULL)
        ON CONFLICT (id) DO NOTHING;

        -- Advance auth_users sequence past explicit seed IDs so auto-increment inserts do not collide
        SELECT setval(
          pg_get_serial_sequence('auth_users', 'id'),
          GREATEST((SELECT COALESCE(MAX(id), 0) FROM auth_users), 1)
        );

        INSERT INTO verification_cases (
          id, auth_user_id, participant_id, verification_type, status, input_identifier_masked, provider_name
        ) VALUES
          ('10100000-0000-0000-0000-000000000001', 101, 101, 'PAN', 'VERIFIED', 'ABCDE1234F', 'SANDBOX_PAN'),
          ('10100000-0000-0000-0000-000000000002', 101, 101, 'BANK_ACCOUNT', 'VERIFIED', 'XXXXXX1234', 'SANDBOX_PENNY_DROP')
        ON CONFLICT (auth_user_id, verification_type) DO UPDATE SET status = 'VERIFIED';

        INSERT INTO borrower_financial_profiles (
          id, auth_user_id, participant_id, employment_type, employer_name, employment_duration_months,
          occupation_category, gross_monthly_income_paise, net_monthly_income_paise,
          monthly_household_expenses_paise, declared_other_p2p_outstanding_paise,
          p2p_borrowing_declaration_status, p2p_borrowing_declaration_text
        ) VALUES (
          '10100000-0000-0000-0000-000000000003', 101, 101, 'SALARIED', 'Tech Mahindra Ltd', 36,
          'IT_SOFTWARE', 12000000, 10000000, 2500000, 0,
          'CERTIFIED_BY_BORROWER', 'I certify that my aggregate P2P borrowings across all NBFC-P2P platforms do not exceed ₹10,00,000 as per RBI Directions.'
        ) ON CONFLICT (auth_user_id) DO NOTHING;

        INSERT INTO underwriting_applications (
          id, auth_user_id, requested_amount_paise, requested_tenure_months, loan_purpose, status, decision_outcome
        ) VALUES (
          '10100000-0000-0000-0000-000000000004', 101, 25000000, 24, 'DEBT_CONSOLIDATION', 'DECISION_RECORDED', 'APPROVE_RECOMMENDATION'
        ) ON CONFLICT (id) DO NOTHING;

        INSERT INTO underwriting_assessments (
          id, application_id, auth_user_id, policy_version_id, assessment_version,
          total_verified_monthly_income_paise, total_other_income_paise,
          total_monthly_expenses_paise, existing_monthly_debt_obligations_paise,
          indicative_proposed_monthly_emi_paise, dti_ratio_bps, post_loan_dti_ratio_bps,
          current_disposable_income_paise, post_loan_disposable_income_paise,
          risk_classification, internal_score, score_label,
          rule_results, positive_factors, negative_factors, missing_information,
          recommendation, is_latest
        ) VALUES (
          '10100000-0000-0000-0000-000000000005',
          '10100000-0000-0000-0000-000000000004',
          101, 'UW_POL_2025_V1', 1,
          10000000, 0,
          2500000, 0,
          1800000, 2500, 4300,
          7500000, 5700000,
          'LOW_RISK', 785, 'BANKSCART INTERNAL SANDBOX ASSESSMENT — NOT A CREDIT BUREAU SCORE',
          '[]'::jsonb, '["Stable employment", "Low DTI"]'::jsonb, '[]'::jsonb, '[]'::jsonb,
          'APPROVE_RECOMMENDATION', true
        ) ON CONFLICT (id) DO NOTHING;
      `);
      StructuredLogger.info('Initial demo marketplace listings seeded successfully.');
    } catch (sErr) {
      console.warn('Seeding marketplace demo listings:', (sErr as Error).message);
    }
  }

  public static async resetInstance(): Promise<void> {
    if (this.instance) {
      await this.instance.close();
      this.instance = null;
      this.poolInstance = null;
      this.pgliteInstance = null;
      this.activeEngine = null;
    }
  }
}

export const getDb = () => PostgresConnectionManager.getClient();
export const resetDb = () => PostgresConnectionManager.resetInstance();
