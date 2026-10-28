import 'server-only';
import { newDoc, toBuffer, header, fields, perforation, heading, footer, C } from './doc';
import { fmtDateTime, kgText, STREAM_LABEL } from '@/lib/utils';
import { checkManifest } from '@/domain/manifest';
import { weightVariancePct } from '@/domain/carbon';
import type { getManifest } from '../queries/chain';

type D = NonNullable<Awaited<ReturnType<typeof getManifest>>>;

export async function manifestPdf(d: D, baseUrl: string): Promise<Buffer> {
  const { m, facility, collections } = d;
  const doc = newDoc(`Manifest ${m.code}`);
  header(doc, 'Waste consignment manifest', `${m.code}  ·  ${STREAM_LABEL[m.stream]} waste  ·  ${m.status.replace('_', ' ')}`);

  heading(doc, '1. Generator and carrier');
  fields(doc, [['Carrier', d.carrier], ['Transporter licence', m.transporterLicense ?? ''], ['Vehicle', m.vehicleReg ?? ''], ['Driver', m.driverName ?? ''], ['Collected from', m.originText], ['Dispatched', fmtDateTime(m.dispatchedAt)]]);
  perforation(doc);
  heading(doc, '2. Waste');
  fields(doc, [['Stream', STREAM_LABEL[m.stream]], ['Physical nature', m.physicalNature], ['Containers', String(m.containers)], ['Declared weight', kgText(m.declaredKg)], ['Hazardous', m.hazardous ? 'Yes' : 'No'], ['Pickups on this load', String(collections.length)]]);
  perforation(doc);
  heading(doc, '3. Receiving facility');
  const v = m.receivedKg != null ? weightVariancePct(m.declaredKg, m.receivedKg) : null;
  fields(doc, [['Facility', facility.name], ['Operated by', d.facilityOrgName], ['Licence', facility.licenseNo ?? ''], ['Weighed in', m.receivedKg != null ? kgText(m.receivedKg) : 'Not yet weighed'], ['Difference to declared', v == null ? '-' : `${v > 0 ? '+' : ''}${v}%`], ['Delivered', fmtDateTime(m.deliveredAt)]]);
  perforation(doc);

  heading(doc, '4. Signatures');
  const integ = checkManifest(m, collections.map((c) => c.code));
  const sigs: [string, typeof m.carrierSignature, boolean | null][] = [['Carrier', m.carrierSignature, integ.carrier], ['Receiving facility', m.disposerSignature, integ.disposer]];
  const colW = (doc.page.width - 96) / 2, y0 = doc.y;
  sigs.forEach(([role, s, ok], i) => {
    const x = 48 + i * colW;
    doc.fillColor(C.muted).font('Helvetica').fontSize(8.5).text(role, x, y0, { width: colW - 12 });
    if (s) {
      doc.fillColor(C.ink).font('Helvetica-Bold').fontSize(12).text(s.name, x, y0 + 12, { width: colW - 12 });
      doc.fillColor(C.muted).font('Helvetica').fontSize(8.5).text(fmtDateTime(s.at), x, y0 + 28, { width: colW - 12 });
      doc.fillColor(ok === false ? C.danger : C.ok).text(ok === false ? 'Signature does not match record' : 'Signature matches record', x, y0 + 40, { width: colW - 12 });
      doc.fillColor(C.muted).fontSize(7).text(s.hash, x, y0 + 54, { width: colW - 12 });
    } else doc.fillColor(C.muted).font('Helvetica').fontSize(10).text('Not yet signed', x, y0 + 14);
  });
  doc.y = y0 + 80;

  heading(doc, 'Pickups');
  doc.font('Helvetica').fontSize(8.5).fillColor(C.ink);
  collections.slice(0, 14).forEach((c) => doc.text(`${c.code}   ${c.sourceName ?? ''}   ${kgText(c.weightKg)}`, 48, doc.y, { width: doc.page.width - 96 }));
  if (collections.length > 14) doc.fillColor(C.muted).text(`and ${collections.length - 14} more`);

  await footer(doc, `${baseUrl}/verify/${m.verifyToken}`, `Fingerprint ${m.contentHash?.slice(0, 32) ?? ''}. Scanning this code shows the live status and re-checks the signatures.`);
  return toBuffer(doc);
}
