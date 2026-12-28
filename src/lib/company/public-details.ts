// Phase 100: the approved company and complaint officer details, for public pages. Fails to "nothing published".
import { PostgresConnectionManager, type DatabaseClient } from '@/db/client';
import { COMPANY_KEY, NO_COMPANY, OFFICER_KEY, type PublicCompany } from './details';

export async function publicCompany(client?: Pick<DatabaseClient, 'query'>): Promise<PublicCompany> {
  try {
    const db = client || (await PostgresConnectionManager.getClient());
    const rows = (await db.query<any>(`SELECT config_key, config_value FROM platform_system_config WHERE config_key = ANY($1::text[]);`, [[COMPANY_KEY, OFFICER_KEY]])).rows;
    const of = (k: string) => rows.find((r: any) => r.config_key === k)?.config_value || {};
    const c = of(COMPANY_KEY);
    const o = of(OFFICER_KEY);
    return {
      company: c.legalName ? { legalName: c.legalName, cin: c.cin, registeredOffice: c.registeredOffice, supportEmail: c.supportEmail, supportPhone: c.supportPhone || null } : null,
      officer: o.name ? { name: o.name, designation: o.designation, address: o.address, phone: o.phone, email: o.email } : null,
    };
  } catch {
    return NO_COMPANY;
  }
}

/** Keeps the officer record that complaints and key fact statements read in step. Same transaction as the approval. */
export async function applyOfficer(tx: Pick<DatabaseClient, 'query'>, v: any): Promise<void> {
  const on = Boolean(v?.name);
  await tx.query(
    `UPDATE grievance_governance_config SET config_status = $1, officer_name = $2, designation = $3, office_address = $4, telephone = $5, email = $6,
       appointed_on = $7::date, updated_at = CURRENT_TIMESTAMP WHERE id = 1;`,
    on ? ['CONFIGURED', v.name, v.designation, v.address, v.phone, v.email, v.appointedOn] : ['PENDING_BOARD_APPOINTMENT', null, null, null, null, null, null]
  );
}
