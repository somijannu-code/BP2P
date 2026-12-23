// POST /api/v1/admin/bcp-register/exports/[id]/download — Phase 87: the encrypted register file, for the person
// who asked for it only. POST (with the CSRF token) because every download is recorded in the audit log.
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';
import { BcpRegisterService } from '@/lib/bcp/register-exports';
import { actorFrom, bcpErrorResponse } from '../../../http';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['ADMIN', 'COMPLIANCE']);
    const file = await BcpRegisterService.download({ actor: actorFrom(req, auth), exportId: String(id) });
    return new NextResponse(new Uint8Array(file.bytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${file.fileName}"`,
        'Content-Length': String(file.bytes.length),
        'X-Content-SHA256': file.sha256,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    return bcpErrorResponse(err);
  }
}
