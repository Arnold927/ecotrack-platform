export const LICENSE_TYPES = {
  transporter: { label: 'Waste transporter licence', prefix: 'TL', fee: 'licence.transporter', orgs: ['operator'] },
  facility: { label: 'Treatment or recycling facility licence', prefix: 'RF', fee: 'licence.facility', orgs: ['recycler'] },
  disposal: { label: 'Disposal site licence', prefix: 'DS', fee: 'licence.landfill', orgs: ['municipality'] },
} as const;
export type LicenseType = keyof typeof LICENSE_TYPES;

export const CHECKLISTS: Record<string, string[]> = {
  operator: ['Transporter licence displayed and valid', 'Every vehicle carries a current NEMA permit', 'Waste is separated at source', 'Signed manifests travel with each load', 'Crew wear protective equipment', 'Vehicles are covered and do not spill'],
  recycler: ['Facility licence displayed and valid', 'Weighbridge is calibrated', 'Incoming loads are recorded against manifests', 'Residue is stored and disposed of lawfully', 'Fire safety equipment is in place', 'Staff have protective equipment and training', 'Effluent and runoff are controlled'],
  municipality: ['Waste is covered daily', 'Leachate collection works', 'Fence and gate control access', 'Waste pickers are kept off the working face', 'Gas monitoring is in place'],
};
export const checklistFor = (orgType: string) => CHECKLISTS[orgType] ?? CHECKLISTS.operator;

/** All items met is a pass; one or two misses is conditional with actions; more is a fail. */
export function inspectionResult(checklist: Record<string, boolean>): 'pass' | 'conditional' | 'fail' {
  const vals = Object.values(checklist);
  const missed = vals.filter((v) => !v).length;
  return missed === 0 ? 'pass' : missed <= 2 ? 'conditional' : 'fail';
}

export const SEVERITY_PENALTY: Record<string, number> = { minor: 10_000, major: 50_000, critical: 200_000 };

export const CASE_FLOW: Record<string, string[]> = {
  open: ['issue_notice', 'waive', 'resolve'],
  notice_issued: ['invoice_penalty', 'escalate', 'waive', 'resolve'],
  penalty_invoiced: ['escalate', 'resolve'],
  escalated: ['invoice_penalty', 'resolve', 'waive'],
};

export const REPORT_TYPES = {
  illegal_dumping: { label: 'Illegal dumping', priority: 'normal' },
  missed_pickup: { label: 'Missed pickup', priority: 'normal' },
  overflowing_bin: { label: 'Overflowing bin', priority: 'normal' },
  burning: { label: 'Open burning', priority: 'high' },
  hazardous: { label: 'Hazardous waste', priority: 'high' },
  blocked_drain: { label: 'Waste blocking a drain', priority: 'high' },
  other: { label: 'Something else', priority: 'normal' },
} as const;
export type ReportType = keyof typeof REPORT_TYPES;

export const REPORT_FLOW = ['new', 'acknowledged', 'assigned', 'in_progress', 'resolved', 'rejected'] as const;

/** Great-circle distance in metres. */
export function distanceM(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
