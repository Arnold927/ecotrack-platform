import 'server-only';
import { newDoc, toBuffer, header, fields, perforation, heading, C } from './doc';
import { fmtKes } from '@/lib/utils';

type Row = { p: { gross: number; paye: number; nssf: number; shif: number; housingLevy: number; otherDeductions: number; net: number; breakdown: Record<string, number> }; e: { name: string; jobTitle: string; kraPin: string | null; nssfNo: string | null; shaNo: string | null }; run: { period: string; status: string }; org: { name: string; kraPin: string | null } };

export async function payslipPdf(r: Row): Promise<Buffer> {
  const doc = newDoc(`Payslip ${r.run.period}`);
  header(doc, 'Payslip', `${r.run.period}  ·  ${r.org.name}`);
  fields(doc, [['Employee', r.e.name], ['Job title', r.e.jobTitle], ['KRA PIN', r.e.kraPin ?? ''], ['NSSF no.', r.e.nssfNo ?? ''], ['SHA no.', r.e.shaNo ?? ''], ['Employer PIN', r.org.kraPin ?? '']]);
  perforation(doc);
  heading(doc, 'Earnings and deductions');
  const right = doc.page.width - 48;
  const row = (label: string, v: number, opts: { bold?: boolean; neg?: boolean } = {}) => {
    const y = doc.y;
    doc.fillColor(opts.bold ? C.ink : C.muted).font(opts.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(opts.bold ? 12 : 10).text(label, 48, y, { width: 300 });
    doc.fillColor(C.ink).text((opts.neg ? '− ' : '') + fmtKes(v), 350, y, { width: right - 350, align: 'right' });
    doc.y = y + (opts.bold ? 22 : 17);
  };
  row('Gross pay', r.p.gross, { bold: true });
  row('NSSF', r.p.nssf, { neg: true }); row('SHIF', r.p.shif, { neg: true }); row('Affordable housing levy', r.p.housingLevy, { neg: true });
  row('Taxable pay', r.p.breakdown.taxable ?? 0);
  row('PAYE after personal relief', r.p.paye, { neg: true });
  if (r.p.otherDeductions > 0) row('Advance recovered', r.p.otherDeductions, { neg: true });
  doc.moveTo(48, doc.y).lineTo(right, doc.y).strokeColor(C.line).stroke(); doc.y += 8;
  row('Net pay', r.p.net, { bold: true });
  doc.y += 16;
  doc.fillColor(C.muted).font('Helvetica').fontSize(8).text(`Employer also pays NSSF ${fmtKes(r.p.breakdown.employerNssf ?? 0)} and housing levy ${fmtKes(r.p.breakdown.employerHousing ?? 0)} on your behalf.${r.run.status === 'draft' ? ' DRAFT: not yet approved.' : ''}`, 48, doc.y, { width: right - 48 });
  return toBuffer(doc);
}
