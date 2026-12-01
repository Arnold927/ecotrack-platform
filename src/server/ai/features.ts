import 'server-only';
import * as z from 'zod/v4';
import { z as zin } from 'zod';
import { eq } from 'drizzle-orm';
import { db, t } from '@/db';
import { UserError } from '../errors';
import { ensure } from '../auth/guard';
import type { SessionUser } from '../auth/session';
import { getReport } from '../regulator/citizen';
import { getInspection } from '../regulator/inspections';
import { volumeOutlook } from '../queries/analytics';
import { REPORT_TYPES } from '@/domain/regulation';
import { askClaude, dataBlock } from './claude';

/* ───────────────────────── 1. Response plan for a reported problem ───────────────────────── */

export const TEAMS = ['Collection crew', 'Street cleaning', 'Drainage and sewer', 'Public health', 'Enforcement and compliance', 'Contractor or operator', 'Recycler', 'Community mobilisation', 'Other'] as const;

const issueSchema = z.object({
  responsibleTeam: z.enum(TEAMS),
  urgency: z.enum(['low', 'normal', 'high', 'urgent']),
  urgencyStatement: z.string(),
  suggestedActions: z.array(z.string()),
});
export type IssueAdvice = { responsibleTeam: string; urgency: string; urgencyStatement: string; suggestedActions: string[]; model: string };

/** Pulls the record on the server, so a caller can only ask about records they are allowed to see. */
async function issueText(user: SessionUser, source: 'citizen_report' | 'inspection', id: string): Promise<string> {
  if (source === 'citizen_report') {
    ensure(user, 'citizen:triage');
    const d = await getReport(user, id);
    if (!d) throw new UserError('Report not found.');
    const r = d.r;
    return [`Type: ${REPORT_TYPES[r.type as keyof typeof REPORT_TYPES]?.label ?? r.type}`, `Where: ${r.locationText}${d.zone ? ` (zone ${d.zone})` : ''}`, `Reported: ${r.createdAt.toISOString().slice(0, 10)}`, `Current priority: ${r.priority}`, `Current status: ${r.status}`, dataBlock('resident description', r.details ?? '(no description given)')].join('\n');
  }
  ensure(user, 'inspections:manage');
  const r = await getInspection(user, id);
  if (!r) throw new UserError('Inspection not found.');
  if (r.i.status !== 'completed') throw new UserError('Complete the inspection first. Advice is based on what the inspector found.');
  const failed = Object.entries(r.i.checklist).filter(([, v]) => !v).map(([k]) => k);
  return [`Organisation inspected: ${r.org} (${r.orgType})`, `Facility: ${r.facility ?? 'not specified'}`, `Result: ${r.i.result ?? 'not recorded'}`, `Checklist items that failed: ${failed.length ? failed.join('; ') : 'none'}`, dataBlock('inspector findings', r.i.findings ?? '(none written)'), dataBlock('actions the inspector listed', r.i.actions ?? '(none written)')].join('\n');
}

export async function adviseOnIssue(user: SessionUser, source: 'citizen_report' | 'inspection', id: string): Promise<IssueAdvice> {
  ensure(user, 'ai:use');
  const text = await issueText(user, source, id);
  const { result, model } = await askClaude({
    user, feature: `issue.${source}`, schema: issueSchema, maxTokens: 1200,
    system: source === 'citizen_report'
      ? 'A resident reported a waste problem to the city. Suggest who should deal with it, how urgent it is, and the concrete steps. Urgent means a risk to health or safety within a day (burning waste, blocked drains in the rainy season, hazardous or medical waste, an animal carcass). Write the urgency statement as one sentence that a supervisor can read aloud. Give 3 to 5 actions, each one sentence, starting with a verb, in the order they should happen.'
      : 'A regulator completed an inspection of a waste operator. Suggest which team should follow up, how urgent the follow-up is, and concrete corrective steps tied to what failed. Do not decide penalties or legal outcomes; the officer does that. Give 3 to 5 actions, each one sentence, starting with a verb, in the order they should happen.',
    prompt: `Record:\n${text}\n\nGive your advice.`,
  });
  const actions = result.suggestedActions.map((a) => a.trim()).filter(Boolean).slice(0, 6);
  if (actions.length < 3 || !result.urgencyStatement.trim()) throw new UserError('The AI engine’s answer was too thin to use. Try again.');
  return { responsibleTeam: result.responsibleTeam, urgency: result.urgency, urgencyStatement: result.urgencyStatement.trim(), suggestedActions: actions, model };
}

/* ───────────────────────── 2. Carbon estimate ───────────────────────── */

const carbonSchema = z.object({
  estimateKgCo2e: z.number(), lowKgCo2e: z.number(), highKgCo2e: z.number(),
  climateRating: z.enum(['A', 'B', 'C', 'D', 'E']),
  creditReadiness: z.enum(['low', 'medium', 'high']),
  explanation: z.string(), assumptions: z.array(z.string()), evidenceNeeded: z.array(z.string()),
});
export type CarbonAdvice = {
  material: string; outputKg: number; tableKgCo2e: number; factorPerKg: number;
  estimateKgCo2e: number; lowKgCo2e: number; highKgCo2e: number; climateRating: string; creditReadiness: string;
  explanation: string; assumptions: string[]; evidenceNeeded: string[]; differsFromTable: boolean; model: string;
};
/** The form’s input uses the same zod as the rest of the app; the AI engine’s answer shapes above use zod/v4, which the Anthropic SDK needs. */
export const carbonInput = zin.object({ factorKey: zin.string().min(1), outputKg: zin.coerce.number({ invalid_type_error: 'Enter the weight in kg.' }).positive('Enter the weight in kg.').max(10_000_000, 'That is more than ten thousand tonnes. Check the weight.'), process: zin.string().max(300).optional() });

/**
 * The factor table gives the figure to use. The AI engine adds a second opinion, a rating, and what evidence a carbon-credit buyer would ask for.
 * If the AI engine’s estimate is far from the table it is flagged and the table wins.
 */
export async function adviseOnCarbon(user: SessionUser, raw: zin.input<typeof carbonInput>): Promise<CarbonAdvice> {
  ensure(user, 'ai:use');
  const i = carbonInput.parse(raw);
  const [f] = await db.select().from(t.emissionFactors).where(eq(t.emissionFactors.key, i.factorKey));
  if (!f) throw new UserError('Pick a material from the list.');
  const table = Math.round(i.outputKg * f.avoidedKgCo2ePerKg * 100) / 100;
  const { result, model } = await askClaude({
    user, feature: 'carbon', schema: carbonSchema, maxTokens: 1500,
    system: 'You review planned recycling and composting activity for avoided greenhouse-gas emissions. Estimate the emissions avoided by recovering this material compared with disposal at an open dump or landfill in Kenya, in kg CO2-equivalent, with a low and high bound. Rate the climate benefit per kilogram from A (very high) to E (low). Say how ready the activity is to support a carbon-credit claim: low, medium or high. Never present the estimate as verified or as a credit; it is a planning figure. List the assumptions you made and the evidence a buyer or verifier would ask for (weighbridge tickets, chain-of-custody records, baseline, additionality). Keep the explanation under 120 words.',
    prompt: `Material recovered: ${f.label}\nRecovered weight: ${i.outputKg} kg\nProcess: ${i.process?.trim() || 'not described'}\nThe platform's emission-factor table gives ${f.avoidedKgCo2ePerKg} kg CO2e avoided per kg for this material, so ${table} kg CO2e in total. Treat this as a reference, not as the answer to repeat.`,
  });
  const nums = [result.estimateKgCo2e, result.lowKgCo2e, result.highKgCo2e];
  if (nums.some((n) => !Number.isFinite(n) || n < 0) || result.lowKgCo2e > result.estimateKgCo2e || result.estimateKgCo2e > result.highKgCo2e) throw new UserError('The AI engine’s numbers did not add up. Try again.');
  const differs = table > 0 && Math.abs(result.estimateKgCo2e - table) / table > 0.5;
  return {
    material: f.label, outputKg: i.outputKg, tableKgCo2e: table, factorPerKg: f.avoidedKgCo2ePerKg,
    estimateKgCo2e: Math.round(result.estimateKgCo2e * 100) / 100, lowKgCo2e: Math.round(result.lowKgCo2e * 100) / 100, highKgCo2e: Math.round(result.highKgCo2e * 100) / 100,
    climateRating: result.climateRating, creditReadiness: result.creditReadiness, explanation: result.explanation.trim(),
    assumptions: result.assumptions.map((a) => a.trim()).filter(Boolean).slice(0, 6), evidenceNeeded: result.evidenceNeeded.map((a) => a.trim()).filter(Boolean).slice(0, 6),
    differsFromTable: differs, model,
  };
}

/* ───────────────────────── 3. Seasonal outlook ───────────────────────── */

const outlookSchema = z.object({
  weeks: z.array(z.object({ valueKg: z.number(), lowKg: z.number(), highKg: z.number() })),
  drivers: z.array(z.string()),
  explanation: z.string(),
});
export type OutlookAdvice = { weeks: { label: string; value: number; low: number; high: number }[]; drivers: string[]; explanation: string; baseline: { label: string; value: number }[]; model: string };

/** The AI engine’s second opinion on the next four weeks, beside the straight-line trend. It can see seasons and holidays that a straight line cannot. */
export async function adviseOnOutlook(user: SessionUser): Promise<OutlookAdvice> {
  ensure(user, 'ai:use');
  ensure(user, 'analytics:read');
  const vol = await volumeOutlook(user, 26);
  if (vol.history.length < 6) throw new UserError('The AI engine needs at least six full weeks of pickups to say anything useful. Come back when there are more.');
  const hist = vol.history.map((h) => `${h.label}: ${Math.round(h.kg)} kg`).join('\n');
  const base = vol.outlook.map((o) => `${o.label}: ${Math.round(o.value)} kg`).join('\n');
  const { result, model } = await askClaude({
    user, feature: 'outlook', schema: outlookSchema, maxTokens: 1500,
    system: 'You forecast weekly waste collected by a Kenyan operator. Use the weekly history, the straight-line baseline, and what you know about Kenyan seasonality: the long rains (March to May) and short rains (October to December) affect access roads and organic waste weights, school terms and holidays change household and school volumes, and December raises volumes. Return exactly four weeks, in the order given, each with a most likely weight and a low and high bound in kg. Say in plain words what drove any difference from the baseline. Keep the explanation under 120 words. Do not claim certainty.',
    prompt: `Today is ${new Date().toISOString().slice(0, 10)}.\nWeekly weight collected (weeks start Monday, oldest first):\n${hist}\n\nStraight-line baseline for the next four weeks:\n${base}`,
  });
  const peak = Math.max(...vol.history.map((h) => h.kg));
  if (result.weeks.length !== 4) throw new UserError('The AI engine did not return four weeks. Try again.');
  for (const w of result.weeks) if (![w.valueKg, w.lowKg, w.highKg].every(Number.isFinite) || w.lowKg < 0 || w.lowKg > w.valueKg || w.valueKg > w.highKg || w.highKg > peak * 3) throw new UserError('The AI engine’s numbers did not look sensible, so they were not used. Try again.');
  return {
    weeks: result.weeks.map((w, k) => ({ label: vol.outlook[k].label, value: Math.round(w.valueKg), low: Math.round(w.lowKg), high: Math.round(w.highKg) })),
    drivers: result.drivers.map((d) => d.trim()).filter(Boolean).slice(0, 5), explanation: result.explanation.trim(),
    baseline: vol.outlook.map((o) => ({ label: o.label, value: Math.round(o.value) })), model,
  };
}
