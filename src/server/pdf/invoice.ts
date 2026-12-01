import 'server-only';
import { newDoc, toBuffer, header, fields, perforation, heading, footer, C } from './doc';
import { fmtDate, fmtKes } from '@/lib/utils';

type Inv = { number: string; billToName: string; issueDate: string; dueDate: string; status: string; kind: string; lines: { description: string; qty: number; unitPrice: number }[]; subtotal: number; taxRatePct: number; tax: number; total: number; amountPaid: number; verifyToken: string };

export async function invoicePdf(inv: Inv, issuer: { name: string; kraPin?: string | null; address?: string | null; howToPay?: string }, baseUrl: string): Promise<Buffer> {
  const doc = newDoc(`Invoice ${inv.number}`);
  header(doc, 'Invoice', `${inv.number}  ·  ${inv.status.replace('_', ' ')}`);
  fields(doc, [['From', issuer.name], ['KRA PIN', issuer.kraPin ?? ''], ['Address', issuer.address ?? ''], ['Billed to', inv.billToName], ['Issued', fmtDate(inv.issueDate)], ['Due', fmtDate(inv.dueDate)]]);
  perforation(doc);
  heading(doc, 'Items');
  const x = [48, 330, 380, 470], right = doc.page.width - 48;
  doc.fillColor(C.muted).font('Helvetica').fontSize(8.5);
  doc.text('Description', x[0], doc.y + 4); const hy = doc.y - 10;
  doc.text('Qty', x[1], hy, { width: 40, align: 'right' }).text('Unit price', x[2], hy, { width: 80, align: 'right' }).text('Amount', x[3], hy, { width: right - x[3], align: 'right' });
  doc.y = hy + 16;
  doc.moveTo(48, doc.y).lineTo(right, doc.y).strokeColor(C.line).lineWidth(1).stroke(); doc.y += 6;
  for (const l of inv.lines) {
    const y = doc.y;
    doc.fillColor(C.ink).font('Helvetica').fontSize(10).text(l.description, x[0], y, { width: 270 });
    const h = doc.y - y;
    doc.text(String(l.qty), x[1], y, { width: 40, align: 'right' }).text(fmtKes(l.unitPrice), x[2], y, { width: 80, align: 'right' }).text(fmtKes(l.qty * l.unitPrice), x[3], y, { width: right - x[3], align: 'right' });
    doc.y = y + Math.max(h, 14) + 6;
  }
  doc.moveTo(48, doc.y).lineTo(right, doc.y).strokeColor(C.line).stroke(); doc.y += 8;
  const row = (label: string, value: string, bold = false) => {
    const y = doc.y; doc.fillColor(bold ? C.ink : C.muted).font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 12 : 10);
    doc.text(label, x[1] - 40, y, { width: 130 }).text(value, x[3], y, { width: right - x[3], align: 'right' }); doc.y = y + (bold ? 20 : 16);
  };
  row('Subtotal', fmtKes(inv.subtotal)); row(`VAT ${inv.taxRatePct}%`, fmtKes(inv.tax)); row('Total', fmtKes(inv.total), true);
  if (inv.amountPaid > 0) { row('Paid', fmtKes(inv.amountPaid)); row('Balance due', fmtKes(inv.total - inv.amountPaid), true); }
  if (issuer.howToPay && ['sent', 'partially_paid'].includes(inv.status)) { doc.y += 6; heading(doc, 'How to pay'); doc.fillColor(C.ink).font('Helvetica').fontSize(10).text(issuer.howToPay, 48, doc.y, { width: doc.page.width - 96 }); }
  await footer(doc, `${baseUrl}/verify/${inv.verifyToken}`, 'Scan to check that this invoice is genuine and see whether it has been paid.');
  return toBuffer(doc);
}
