import 'server-only';
import { newDoc, toBuffer, footer, C, type Doc } from './doc';
import { fmtDec } from '@/lib/utils';
import type { Chart } from '../env/reports';
import { ASSURANCE_LABEL, type Assurance } from '@/domain/assurance';

/**
 * An environmental report as a client would be given it: the consultancy's name and logo if it prepared the report,
 * a chart for each main measure, every figure, who has signed it, and a code to check it online.
 * The charts are drawn from the monthly values saved with the report, so they always show what the figures were when it was issued.
 */
export type EnvReportPdf = {
  title: string; kind: string; org: string; by: string | null; createdAt: Date; summary: Record<string, unknown>; verifyToken: string; contentHash: string;
  charts: Chart[];
  preparedBy: { name: string; footerText: string | null; logo: Buffer | null } | null;
  assurance: { state: Assurance; approved: { by: string; org: string | null; at: Date } | null; verified: { by: string; org: string | null; at: Date } | null; returned: { org: string | null; at: Date } | null };
};

/** Series colours for print: dark teal, amber, rust, slate. Each series is also named in the legend, so colour is never the only cue. */
const SERIES = ['#0F4C5C', '#E39B00', '#B5532A', '#6B7FA3'];
const LEFT = 48;
const bottomLimit = (doc: Doc) => doc.page.height - 64;

function ensureSpace(doc: Doc, h: number) { if (doc.y + h > bottomLimit(doc)) { doc.addPage(); doc.y = 56; } }

const niceMax = (v: number) => {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v)), f = v / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
};
const compact = (v: number) => (Math.abs(v) >= 1e6 ? `${fmtDec(v / 1e6, 1)}M` : Math.abs(v) >= 1e3 ? `${fmtDec(v / 1e3, v >= 1e4 ? 0 : 1)}k` : fmtDec(v, 0));

/** Stacked monthly bars with three grid lines, month labels and a legend. */
function drawChart(doc: Doc, c: Chart) {
  const w = doc.page.width - 96, plotL = LEFT + 40, plotW = w - 40, h = 110;
  ensureSpace(doc, h + 56);
  doc.fillColor(C.ink).font('Helvetica-Bold').fontSize(10.5).text(`${c.title} (${c.unit})`, LEFT, doc.y);
  const top = doc.y + 6;
  const totals = c.labels.map((_, i) => c.series.reduce((a, s) => a + (s.values[i] ?? 0), 0));
  const max = niceMax(Math.max(...totals, 0));
  for (const f of [0, 0.5, 1]) {
    const y = top + h - h * f;
    doc.moveTo(plotL, y).lineTo(plotL + plotW, y).strokeColor(C.line).lineWidth(f === 0 ? 0.9 : 0.4).stroke();
    doc.fillColor(C.muted).font('Helvetica').fontSize(7.5).text(compact(max * f), LEFT, y - 4, { width: 36, align: 'right' });
  }
  const n = c.labels.length, slot = plotW / Math.max(n, 1), bw = Math.min(26, slot * 0.64);
  c.labels.forEach((label, i) => {
    let y = top + h;
    const x = plotL + slot * i + (slot - bw) / 2;
    c.series.forEach((s, k) => {
      const v = s.values[i] ?? 0;
      if (v <= 0) return;
      const bh = Math.max(0.8, (v / max) * h);
      // A 1 pt white gap between stacked segments keeps neighbouring colours apart.
      doc.rect(x, y - bh, bw, Math.max(0.5, bh - (c.series.length > 1 ? 1 : 0))).fill(SERIES[k % SERIES.length]);
      y -= bh;
    });
    if (n <= 14 || i % 2 === 0) doc.fillColor(C.muted).font('Helvetica').fontSize(7).text(label, x - 6, top + h + 4, { width: bw + 12, align: 'center' });
  });
  let lx = plotL;
  const ly = top + h + 18;
  if (c.series.length > 1 || c.series[0]?.name !== 'Total') for (const [k, s] of c.series.entries()) {
    doc.rect(lx, ly + 1, 8, 8).fill(SERIES[k % SERIES.length]);
    doc.fillColor(C.ink).font('Helvetica').fontSize(8).text(s.name, lx + 12, ly, { lineBreak: false });
    lx += 24 + doc.widthOfString(s.name);
  }
  doc.y = ly + 22;
}

export async function envReportPdf(r: EnvReportPdf, baseUrl: string): Promise<Buffer> {
  const doc = newDoc(r.title);
  const w = doc.page.width - 96, right = LEFT + w;
  const by = r.preparedBy;

  // Header: the consultancy's own mark when it prepared the report for a client, the platform's otherwise.
  doc.rect(LEFT, 40, w, 4).fill(C.primary);
  let x = LEFT;
  if (by?.logo) {
    try { doc.image(by.logo, LEFT, 54, { fit: [120, 40] }); x = LEFT + 132; } catch { /* a logo that cannot be drawn is left out, not allowed to stop the report */ }
  }
  doc.fillColor(C.primary).font('Helvetica-Bold').fontSize(11).text(by ? by.name : 'EcoImpact', x, 56, { width: right - x });
  if (by) doc.fillColor(C.muted).font('Helvetica').fontSize(9).text(`Prepared for ${r.org}`, x, 71, { width: right - x });
  doc.fillColor(C.ink).font('Helvetica-Bold').fontSize(20).text(r.title, LEFT, 104, { width: w });
  doc.fillColor(C.muted).font('Helvetica').fontSize(10).text(`${r.org}  ·  generated ${r.createdAt.toISOString().slice(0, 10)}${r.by ? `  ·  by ${r.by}` : ''}`, LEFT, doc.y + 2, { width: w });
  doc.moveTo(LEFT, doc.y + 8).lineTo(right, doc.y + 8).strokeColor(C.line).lineWidth(1).stroke();
  doc.y += 20;

  // Where the report stands in its review.
  const a = r.assurance;
  const tone = a.state === 'verified' ? C.ok : a.state === 'returned' ? C.danger : a.state === 'approved' ? C.primary : C.muted;
  doc.roundedRect(LEFT, doc.y, w, 44, 4).fillAndStroke(C.sunken, C.line);
  const bx = doc.y;
  doc.circle(LEFT + 14, bx + 14, 4).fill(tone);
  doc.fillColor(C.ink).font('Helvetica-Bold').fontSize(10).text(ASSURANCE_LABEL[a.state], LEFT + 26, bx + 8, { width: w - 36 });
  const lines = [
    a.approved ? `Approved by ${a.approved.by}${a.approved.org ? `, ${a.approved.org}` : ''} on ${a.approved.at.toISOString().slice(0, 10)}` : 'Not yet approved by the organisation',
    a.verified ? `Verified by ${a.verified.by}${a.verified.org ? `, ${a.verified.org}` : ''} on ${a.verified.at.toISOString().slice(0, 10)}` : a.returned ? `Returned by ${a.returned.org ?? 'the verifier'} on ${a.returned.at.toISOString().slice(0, 10)}` : 'Not yet verified independently',
  ];
  doc.fillColor(C.muted).font('Helvetica').fontSize(8.5).text(lines.join('   ·   '), LEFT + 26, bx + 24, { width: w - 36 });
  doc.y = bx + 58;

  for (const c of r.charts) drawChart(doc, c);

  ensureSpace(doc, 40);
  doc.fillColor(C.ink).font('Helvetica-Bold').fontSize(12).text('Figures', LEFT, doc.y);
  doc.y += 8;
  for (const [k, v] of Object.entries(r.summary)) {
    ensureSpace(doc, 20);
    const y = doc.y;
    doc.fillColor(C.muted).font('Helvetica').fontSize(9.5).text(k, LEFT, y, { width: 330 });
    doc.fillColor(C.ink).font('Helvetica-Bold').text(typeof v === 'number' ? fmtDec(v, Number.isInteger(v) ? 0 : 2) : String(v), 390, y, { width: right - 390, align: 'right' });
    doc.y = y + 17;
    doc.moveTo(LEFT, doc.y - 3).lineTo(right, doc.y - 3).strokeColor(C.line).lineWidth(0.5).stroke();
  }
  doc.y += 8;
  doc.fillColor(C.muted).font('Helvetica').fontSize(8).text(`Fingerprint ${r.contentHash}`, LEFT, doc.y, { width: w });
  if (by?.footerText) { doc.y += 4; doc.text(by.footerText, LEFT, doc.y, { width: w }); }

  // The check code sits in the foot of the last page; if the figures reach it, it goes on a page of its own.
  if (doc.y > doc.page.height - 150) { doc.addPage(); }
  await footer(doc, `${baseUrl}/verify/${r.verifyToken}`, 'Scan to confirm these figures are exactly what was generated, and to see who has signed them. If the page says the fingerprint does not match, do not rely on this copy.');
  return toBuffer(doc);
}
