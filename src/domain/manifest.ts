import { createHash } from 'node:crypto';

/** Stable JSON: object keys sorted so the same content always hashes the same. */
export function canonical(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  const o = v as Record<string, unknown>;
  return '{' + Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + canonical(o[k])).join(',') + '}';
}
export const sha = (s: string) => createHash('sha256').update(s).digest('hex');

export type ManifestContent = {
  code: string;
  origin: string;
  /** Immutable id, so renaming a facility never invalidates a signed manifest. */
  destinationFacilityId: string;
  stream: string;
  physicalNature: string;
  containers: number;
  declaredKg: number;
  vehicleReg: string | null;
  driverName: string | null;
  transporterLicense: string | null;
  collectionCodes: string[];
};

/** Hash of the manifest's declared content. Signatures bind to this, so editing it after signing breaks verification. */
export function manifestContentHash(c: ManifestContent): string {
  return sha(canonical({ ...c, collectionCodes: [...c.collectionCodes].sort() }));
}

export type SignRole = 'generator' | 'carrier' | 'disposer';

export function signatureHash(contentHash: string, role: SignRole, name: string, atIso: string, extra?: { receivedKg?: number }): string {
  return sha(canonical({ contentHash, role, name, at: atIso, ...extra }));
}

export type ManifestRow = {
  code: string; originText: string; destinationFacilityId: string; stream: string; physicalNature: string; containers: number; declaredKg: number;
  vehicleReg: string | null; driverName: string | null; transporterLicense: string | null; contentHash: string | null; receivedKg: number | null;
  carrierSignature: { name: string; at: string; hash: string } | null; disposerSignature: { name: string; at: string; hash: string } | null;
};

export type Integrity = { content: boolean; carrier: boolean | null; disposer: boolean | null };

/** Recompute every hash from the stored fields. false means something was changed after signing. */
export function checkManifest(m: ManifestRow, collectionCodes: string[]): Integrity {
  const content = m.contentHash === manifestContentHash({
    code: m.code, origin: m.originText, destinationFacilityId: m.destinationFacilityId, stream: m.stream, physicalNature: m.physicalNature, containers: m.containers,
    declaredKg: m.declaredKg, vehicleReg: m.vehicleReg, driverName: m.driverName, transporterLicense: m.transporterLicense, collectionCodes,
  });
  const c = m.carrierSignature, d = m.disposerSignature;
  return {
    content,
    carrier: c && m.contentHash ? signatureHash(m.contentHash, 'carrier', c.name, c.at) === c.hash : null,
    disposer: d && m.contentHash ? signatureHash(m.contentHash, 'disposer', d.name, d.at, { receivedKg: m.receivedKg ?? undefined }) === d.hash : null,
  };
}
