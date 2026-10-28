import 'server-only';
import { newDoc, toBuffer, header, fields, heading, footer, C } from './doc';
import { fmtDec } from '@/lib/utils';

export async function reportPdf(r: { title: string; kind: string; org: string; by: string | null; createdAt: Date; summary: Record<string, unknown>; verifyToken: string; contentHash: string }, baseUrl: string): Promise<Buffer> {
  const doc = newDoc(r.title);
  header(doc, r.title, `${r.org}  ·  generated ${r.createdAt.toISOString().slice(0, 10)}`);
  fields(doc, [['Prepared by', r.by ?? 'Unknown'], ['Organisation', r.org], ['Report type', r.kind]], 3);
  heading(doc, 'Figures');
  const right = doc.page.width - 48;
  for (const [k, v] of Object.entries(r.summary)) {
    const y = doc.y;
    doc.fillColor(C.muted).font('Helvetica').fontSize(10).text(k, 48, y, { width: 320 });
    doc.fillColor(C.ink).font('Helvetica-Bold').text(typeof v === 'number' ? fmtDec(v, Number.isInteger(v) ? 0 : 2) : String(v), 380, y, { width: right - 380, align: 'right' });
    doc.y = y + 18;
    doc.moveTo(48, doc.y - 3).lineTo(right, doc.y - 3).strokeColor(C.line).lineWidth(0.5).stroke();
  }
  doc.y += 10;
  doc.fillColor(C.muted).font('Helvetica').fontSize(8).text(`Fingerprint ${r.contentHash}`, 48, doc.y, { width: right - 48 });
  await footer(doc, `${baseUrl}/verify/${r.verifyToken}`, 'Scan to confirm these figures are exactly what was generated. If the page says the fingerprint does not match, do not rely on this copy.');
  return toBuffer(doc);
}
