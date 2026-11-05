import 'server-only';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';

export const C = { ink: '#14212B', muted: '#5B6B76', line: '#D9E0E4', primary: '#0F4C5C', amber: '#F2A900', ok: '#2E7D4F', danger: '#C23B2E', sunken: '#F1F4F5' };

export type Doc = InstanceType<typeof PDFDocument>;

export function newDoc(title: string): Doc {
  return new PDFDocument({ size: 'A4', margins: { top: 48, bottom: 56, left: 48, right: 48 }, info: { Title: title, Producer: 'EcoImpact', Creator: 'EcoImpact' }, bufferPages: true });
}

export function toBuffer(doc: Doc): Promise<Buffer> {
  return new Promise((res, rej) => {
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c)); doc.on('end', () => res(Buffer.concat(chunks))); doc.on('error', rej);
    doc.end();
  });
}

export function header(doc: Doc, title: string, subtitle: string) {
  const w = doc.page.width - 96;
  doc.rect(48, 40, w, 4).fill(C.primary);
  doc.fillColor(C.primary).font('Helvetica-Bold').fontSize(11).text('EcoImpact', 48, 54);
  doc.fillColor(C.ink).font('Helvetica-Bold').fontSize(22).text(title, 48, 72);
  doc.fillColor(C.muted).font('Helvetica').fontSize(10).text(subtitle, 48, 100);
  doc.moveTo(48, 122).lineTo(48 + w, 122).strokeColor(C.line).lineWidth(1).stroke();
  doc.y = 136;
}

export function fields(doc: Doc, rows: [string, string][], cols = 3) {
  const w = doc.page.width - 96, cw = w / cols, startY = doc.y;
  const rowH = 38;
  rows.forEach(([label, value], i) => {
    const x = 48 + (i % cols) * cw, y = startY + Math.floor(i / cols) * rowH;
    doc.fillColor(C.muted).font('Helvetica').fontSize(8.5).text(label, x, y, { width: cw - 10 });
    doc.fillColor(C.ink).font('Helvetica-Bold').fontSize(11).text(value || '-', x, y + 12, { width: cw - 10, height: 24, ellipsis: true });
  });
  doc.y = startY + Math.ceil(rows.length / cols) * rowH + 6;
}

export function perforation(doc: Doc) {
  doc.save().dash(4, { space: 3 }).moveTo(48, doc.y).lineTo(doc.page.width - 48, doc.y).strokeColor(C.line).lineWidth(1.2).stroke().undash().restore();
  doc.y += 12;
}

export function heading(doc: Doc, text: string) {
  doc.fillColor(C.ink).font('Helvetica-Bold').fontSize(12).text(text, 48, doc.y);
  doc.y += 6;
}

export async function footer(doc: Doc, verifyUrl: string, note: string) {
  const qr = await QRCode.toBuffer(verifyUrl, { margin: 1, width: 220, errorCorrectionLevel: 'M' });
  const y = doc.page.height - 130;
  doc.image(qr, doc.page.width - 48 - 84, y, { width: 84 });
  doc.fillColor(C.ink).font('Helvetica-Bold').fontSize(9).text('Check this record online', 48, y + 6, { width: 360 });
  doc.fillColor(C.muted).font('Helvetica').fontSize(8.5).text(note, 48, y + 20, { width: 360 });
  doc.fillColor(C.primary).fontSize(8.5).text(verifyUrl, 48, y + 52, { width: 360 });
}
