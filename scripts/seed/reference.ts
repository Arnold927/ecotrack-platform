import { db, t } from '../../src/db';

/** Reference data the platform needs on day one. All figures are editable in Settings; replace with audited values before reporting externally. */
export async function seedReference() {
  await db.insert(t.emissionFactors).values([
    { key: 'mixed_recyclables', label: 'Mixed recyclables (sorted bales)', avoidedKgCo2ePerKg: 1.4, yieldPct: 82, note: 'Indicative blend of PET, HDPE, paper and metals.' },
    { key: 'pet', label: 'PET bottles', avoidedKgCo2ePerKg: 1.5, yieldPct: 92, note: 'Indicative.' },
    { key: 'hdpe', label: 'HDPE', avoidedKgCo2ePerKg: 1.3, yieldPct: 90, note: 'Indicative.' },
    { key: 'ldpe_film', label: 'LDPE film', avoidedKgCo2ePerKg: 1.1, yieldPct: 80, note: 'Indicative.' },
    { key: 'pp', label: 'Polypropylene', avoidedKgCo2ePerKg: 1.2, yieldPct: 88, note: 'Indicative.' },
    { key: 'aluminium', label: 'Aluminium cans', avoidedKgCo2ePerKg: 9.0, yieldPct: 95, note: 'Indicative.' },
    { key: 'steel', label: 'Steel and tin', avoidedKgCo2ePerKg: 1.8, yieldPct: 93, note: 'Indicative.' },
    { key: 'glass', label: 'Glass', avoidedKgCo2ePerKg: 0.3, yieldPct: 96, note: 'Indicative.' },
    { key: 'paper', label: 'Paper and cardboard', avoidedKgCo2ePerKg: 2.5, yieldPct: 85, note: 'Indicative.' },
    { key: 'organic_compost', label: 'Organic waste composted', avoidedKgCo2ePerKg: 0.2, yieldPct: 40, note: 'Applied to finished compost weight. Indicative.' },
    { key: 'ewaste', label: 'E-waste (mixed)', avoidedKgCo2ePerKg: 1.5, yieldPct: 70, note: 'Indicative.' },
  ]);

  await db.insert(t.feeSchedule).values([
    { key: 'licence.transporter', label: 'Waste transporter licence', amountKes: 5000, note: 'Placeholder. The regulator sets the real fee.' },
    { key: 'licence.facility', label: 'Treatment or recycling facility licence', amountKes: 10000, note: 'Placeholder.' },
    { key: 'licence.landfill', label: 'Disposal site licence', amountKes: 20000, note: 'Placeholder.' },
    { key: 'permit.vehicle', label: 'Vehicle permit, per vehicle', amountKes: 2000, note: 'Placeholder.' },
    { key: 'inspection.routine', label: 'Routine inspection', amountKes: 3000, note: 'Placeholder.' },
  ]);

  await db.insert(t.eprFeeRates).values([
    { material: 'PET', ratePerTonneKes: 6000, targetRecoveryPct: 40, note: 'Illustrative rate and target.' },
    { material: 'HDPE', ratePerTonneKes: 5000, targetRecoveryPct: 35, note: 'Illustrative.' },
    { material: 'LDPE film', ratePerTonneKes: 7500, targetRecoveryPct: 20, note: 'Illustrative.' },
    { material: 'Polypropylene', ratePerTonneKes: 5000, targetRecoveryPct: 30, note: 'Illustrative.' },
    { material: 'Multilayer / sachet', ratePerTonneKes: 9000, targetRecoveryPct: 10, note: 'Hard to recycle, higher rate. Illustrative.' },
    { material: 'Aluminium', ratePerTonneKes: 3000, targetRecoveryPct: 60, note: 'Illustrative.' },
    { material: 'Glass', ratePerTonneKes: 2000, targetRecoveryPct: 50, note: 'Illustrative.' },
    { material: 'Paper and card', ratePerTonneKes: 2500, targetRecoveryPct: 55, note: 'Illustrative.' },
    { material: 'E-waste', ratePerTonneKes: 12000, targetRecoveryPct: 30, note: 'Illustrative.' },
  ]);
}
