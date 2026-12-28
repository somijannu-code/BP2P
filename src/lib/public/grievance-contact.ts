import { GrievanceRedressalService } from '@/lib/compliance/grievance';
import type { GrievanceContact } from '@/lib/help/articles';

/** The grievance officer to show the public. Placeholder details are never shown as if they were real. */
export async function grievanceContact(): Promise<GrievanceContact> {
  try {
    const g = await GrievanceRedressalService.getGovernanceConfig();
    if (g.configStatus === 'CONFIGURED') return { configured: true, name: g.officerName, email: g.email || null, telephone: g.telephone || null, address: g.officeAddress || null };
  } catch {
    // fall through
  }
  return { configured: false, name: 'To be appointed', email: null, telephone: null };
}
