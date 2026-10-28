import 'server-only';
import { newDoc, toBuffer, header, fields, perforation, heading, footer, C } from './doc';
import { fmtDateTime, fmtDec, kgText, STREAM_LABEL } from '@/lib/utils';
import type { getBatch } from '../queries/chain';

type D = NonNullable<Awaited<ReturnType<typeof getBatch>>>;

export async function batchPdf(d: D, baseUrl: string): Promise<Buffer> {
  const { b, facility } = d;
  const doc = newDoc(`Processing certificate ${b.code}`);
  header(doc, 'Processing and recovery certificate', `${b.code}  ·  ${STREAM_LABEL[b.stream]}  ·  ${b.status}`);
  heading(doc, 'Facility');
  fields(doc, [['Facility', facility.name], ['Operated by', d.processor], ['Licence', facility.licenseNo ?? ''], ['Material', b.material], ['Method', b.method], ['Processed', fmtDateTime(b.processedAt)]]);
  perforation(doc);
  heading(doc, 'Mass balance');
  fields(doc, [['Received', kgText(b.receivedKg)], ['Recovered output', kgText(b.outputKg)], ['Residue to disposal', kgText(b.residueKg)], ['Diverted from disposal', `${fmtDec(b.diversionRate * 100, 0)}%`], ['Emissions avoided', `${fmtDec(b.co2eAvoidedKg, 0)} kg CO2e`], ['Grade', b.ecoGrade ?? '-']]);
  perforation(doc);
  heading(doc, 'Verification');
  if (b.status === 'verified') {
    doc.fillColor(C.ok).font('Helvetica-Bold').fontSize(12).text('Independently verified', 48, doc.y);
    doc.fillColor(C.ink).font('Helvetica').fontSize(10).text(`By ${d.verifierName ?? 'a reviewer'} on ${fmtDateTime(b.verifiedAt)}`, 48, doc.y + 4);
    if (d.credit) doc.text(`Recovery credit ${d.credit.serial} issued for ${d.credit.tonnes} tonnes.`, 48, doc.y + 4);
  } else doc.fillColor(C.muted).font('Helvetica').fontSize(10).text('Not yet verified. This document is not proof of recovery until an independent party verifies the batch.', 48, doc.y, { width: doc.page.width - 96 });
  doc.y += 18;
  doc.fillColor(C.muted).fontSize(8).text('Emissions avoided are calculated as recovered weight multiplied by the emission factor held in the platform at the time of recording. Factors are indicative unless stated otherwise by the operator.', 48, doc.y, { width: doc.page.width - 96 });
  await footer(doc, `${baseUrl}/verify/${b.verifyToken}`, 'Scan to check the live verification status of this batch.');
  return toBuffer(doc);
}
