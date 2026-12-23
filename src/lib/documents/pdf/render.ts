// Phase 79: small PDF layout helper on pdfkit (MIT, pure JS). Every customer document PDF is built
// from the same service data the web page shows; this file only lays it out.
// Fonts: Geist (SIL OFL 1.1, assets/fonts/geist) so the rupee sign renders; pdfkit's built-in
// Helvetica is never loaded (it has no ₹ glyph and needs data files that bundlers drop).
import path from 'path';
import crypto from 'crypto';
import PDFDocument from 'pdfkit';

const FONT_DIR = path.join(process.cwd(), 'assets', 'fonts', 'geist');
const REGULAR = path.join(FONT_DIR, 'Geist-Regular.ttf');
const BOLD = path.join(FONT_DIR, 'Geist-Bold.ttf');

export type PdfBlock =
  | { kind: 'heading'; text: string }
  | { kind: 'paragraph'; text: string; muted?: boolean }
  | { kind: 'fields'; rows: Array<[string, string]> }
  | { kind: 'table'; columns: Array<{ label: string; width: number; align?: 'left' | 'right' }>; rows: string[][] }
  | { kind: 'preformatted'; text: string };

export interface PdfSpec {
  title: string;
  subtitle?: string;
  reference: string; // printed in the footer of every page
  blocks: PdfBlock[];
  /** Extra footer line, e.g. "Agreement version 2 · content hash …". */
  footerNote?: string;
  sandbox?: boolean;
}

export function isSandboxEnvironment(env: NodeJS.ProcessEnv = process.env): boolean {
  return String(env.FINANCIAL_ENVIRONMENT || 'sandbox').toLowerCase() !== 'production';
}

/** Renders the spec to a PDF buffer. Footer: reference, page n of m, SHA-256 of the content spec. */
export function renderPdf(spec: PdfSpec): Promise<Buffer> {
  const sandbox = spec.sandbox ?? isSandboxEnvironment();
  const contentHash = crypto.createHash('sha256').update(JSON.stringify({ t: spec.title, s: spec.subtitle, r: spec.reference, b: spec.blocks })).digest('hex');
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 56, bottom: 64, left: 50, right: 50 },
      font: REGULAR,
      bufferPages: true,
      info: { Title: spec.title, Author: 'Bankscart', Subject: spec.reference, Keywords: sandbox ? 'sandbox' : '' },
    });
    doc.registerFont('regular', REGULAR);
    doc.registerFont('bold', BOLD);
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const left = doc.page.margins.left;
    const ensure = (h: number) => {
      if (doc.y + h > doc.page.height - doc.page.margins.bottom) doc.addPage();
    };

    // Brand header: Open Ledger geometric split-bar mark (matching BankscartLogo.tsx) + wordmark.
    const markSize = 22;
    const markY = doc.y;
    const s = markSize / 32;
    const grad = doc.linearGradient(left, markY, left + markSize, markY + markSize);
    grad.stop(0, '#0D5E82').stop(1, '#0A7380');
    doc.save();
    doc.roundedRect(left, markY, markSize, markSize, 9 * s).fill(grad);
    doc.roundedRect(left + 8 * s, markY + 8 * s, 6.5 * s, 16 * s, 2 * s).fill('#FFFFFF');
    doc.roundedRect(left + 17.5 * s, markY + 8 * s, 6.5 * s, 9.5 * s, 2 * s).fill('#99DCE6');
    doc.roundedRect(left + 17.5 * s, markY + 19.5 * s, 6.5 * s, 4.5 * s, 2 * s).fill('#FFFFFF');
    doc.restore();
    doc.font('bold').fontSize(16).fillColor('#0A2239').text('Bankscart', left + markSize + 8, markY + 2);
    doc.y = Math.max(doc.y, markY + markSize + 4);
    doc.moveDown(0.35);
    doc.font('bold').fontSize(13).fillColor('#111827').text(spec.title, left, doc.y);
    if (spec.subtitle) doc.font('regular').fontSize(9.5).fillColor('#4b5563').text(spec.subtitle);
    doc.moveDown(0.6);

    for (const b of spec.blocks) {
      if (b.kind === 'heading') {
        ensure(30);
        doc.moveDown(0.4).font('bold').fontSize(11).fillColor('#111827').text(b.text, left, doc.y, { width });
        doc.moveDown(0.2);
      } else if (b.kind === 'paragraph') {
        doc.font('regular').fontSize(b.muted ? 8.5 : 10).fillColor(b.muted ? '#6b7280' : '#111827').text(b.text, left, doc.y, { width, lineGap: 2 });
        doc.moveDown(0.4);
      } else if (b.kind === 'preformatted') {
        doc.font('regular').fontSize(9).fillColor('#111827').text(b.text, left, doc.y, { width, lineGap: 1.5 });
        doc.moveDown(0.4);
      } else if (b.kind === 'fields') {
        for (const [k, v] of b.rows) {
          ensure(16);
          const y = doc.y;
          doc.font('regular').fontSize(9.5).fillColor('#4b5563').text(k, left, y, { width: width * 0.42 });
          const yAfterLabel = doc.y;
          doc.font('bold').fontSize(9.5).fillColor('#111827').text(v || '—', left + width * 0.44, y, { width: width * 0.56 });
          doc.y = Math.max(doc.y, yAfterLabel);
          doc.moveDown(0.15);
        }
        doc.moveDown(0.3);
      } else if (b.kind === 'table') {
        const total = b.columns.reduce((s, c) => s + c.width, 0);
        const widths = b.columns.map((c) => (c.width / total) * width);
        const row = (cells: string[], bold: boolean) => {
          ensure(16);
          const y = doc.y;
          let x = left;
          let maxY = y;
          cells.forEach((cell, i) => {
            doc.font(bold ? 'bold' : 'regular').fontSize(8.5).fillColor('#111827')
              .text(cell ?? '', x + 2, y, { width: widths[i] - 4, align: b.columns[i].align || 'left' });
            maxY = Math.max(maxY, doc.y);
            x += widths[i];
          });
          doc.y = maxY + 2;
          doc.moveTo(left, doc.y).lineTo(left + width, doc.y).lineWidth(0.3).strokeColor('#e5e7eb').stroke();
          doc.y += 2;
        };
        row(b.columns.map((c) => c.label), true);
        for (const r of b.rows) row(r, false);
        doc.moveDown(0.5);
      }
    }

    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      if (sandbox) {
        doc.save();
        doc.rotate(-35, { origin: [doc.page.width / 2, doc.page.height / 2] });
        doc.font('bold').fontSize(46).fillColor('#dc2626').fillOpacity(0.1)
          .text('SANDBOX DOCUMENT', 0, doc.page.height / 2 - 40, { width: doc.page.width, align: 'center', lineBreak: false });
        doc.fontSize(18).text('No real money · not valid as a live record', 0, doc.page.height / 2 + 14, { width: doc.page.width, align: 'center', lineBreak: false });
        doc.restore();
        doc.fillOpacity(1);
      }
      const fy = doc.page.height - doc.page.margins.bottom + 18;
      const bottom = doc.page.margins.bottom;
      doc.page.margins.bottom = 0; // footer sits inside the bottom margin without starting a new page
      doc.font('regular').fontSize(7).fillColor('#6b7280');
      const line1 = `${spec.reference} · Page ${i - range.start + 1} of ${range.count}${sandbox ? ' · Sandbox' : ''}`;
      doc.text(line1, left, fy, { width, align: 'left', lineBreak: false });
      doc.text(`${spec.footerNote ? spec.footerNote + ' · ' : ''}Document SHA-256 ${contentHash.slice(0, 16)}…`, left, fy + 10, { width, align: 'left', lineBreak: false });
      doc.page.margins.bottom = bottom;
    }
    doc.end();
  });
}

export function pdfResponseHeaders(fileName: string): Record<string, string> {
  const safe = fileName.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120) || 'document.pdf';
  return {
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename="${safe}"`,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  };
}
