// Writes docs/security/ROUTE_AUTH_MATRIX.md from the source (Phase 77). Run: npx tsx scripts/security/route-auth-matrix.ts
import * as fs from 'fs';
import * as path from 'path';
import { analyse, renderMarkdown, ROOT } from '../../tests/phase-77/route-auth-matrix';

const { rows } = analyse();
const out = path.join(ROOT, 'docs', 'security', 'ROUTE_AUTH_MATRIX.md');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, renderMarkdown(rows));
console.log(`Wrote ${path.relative(ROOT, out)} (${rows.length} methods).`);
