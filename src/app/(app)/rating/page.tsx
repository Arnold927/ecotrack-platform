import Link from 'next/link';
import { Award } from 'lucide-react';
import { requireCan } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { scorecard, league, recentCertificates, trend, currentRules, rulesHistory, RATING_VIEW_ALL, PERIODS, DEFAULT_DAYS, TREND_DAYS, type RulesVersion } from '@/server/ratings';
import { GRADE_BANDS, MEASURES, ALLOWED, IDLING_ALLOWANCE, MIN_COVERAGE_TO_RATE, MIN_COVERAGE_TO_CERTIFY, type MeasureResult } from '@/domain/rating';
import { PageHeader, Ledger, Section, Panel, EmptyState, ScrollX } from '@/components/page';
import { FormDialog } from '@/components/quick-form';
import { RatingRulesForm } from '@/components/rating-rules-form';
import { ScoreTrend } from '@/components/charts';
import { issueRatingCertificateAction, setRatingRulesAction } from '@/app/actions/admin';
import { Badge } from '@/components/ui/badge';
import { fmtDate, fmtDateTime } from '@/lib/utils';

export const metadata = { title: 'Eco rating and ESG' };
export const dynamic = 'force-dynamic';

type SP = { org?: string; days?: string };
const stars = (n: number | null) => (n == null ? '–' : '★'.repeat(n) + '☆'.repeat(5 - n));
const fmt = (n: number | null) => (n == null ? '–' : String(Math.round(n)));
const pctText = (c: number) => `${Math.round(c * 100)}%`;
const PILLAR_NAME = { E: 'Environmental', S: 'Social', G: 'Governance' } as const;

function Bar({ score }: { score: number | null }) {
  if (score == null) return <span className="text-sm text-muted">Not enough records</span>;
  return (
    <div className="flex items-center gap-3">
      <div className="h-2 w-16 shrink-0 sm:w-28 rounded-full bg-line" role="img" aria-label={`${Math.round(score)} out of 100`}><div className="h-2 rounded-full bg-primary dark:bg-ink" style={{ width: `${Math.max(2, score)}%` }} /></div>
      <span className="num w-9 font-semibold">{Math.round(score)}</span>
    </div>
  );
}

function Measures({ rows, label }: { rows: MeasureResult[]; label: string }) {
  return (
    <ScrollX label={label}>
      <table className="w-full text-left text-sm">
        <thead><tr className="border-b border-line text-muted"><th className="py-2 pr-4 font-medium">Measure</th><th className="py-2 pr-4 font-medium">Score</th><th className="py-2 pr-4 text-right font-medium">Weight</th><th className="hidden py-2 font-medium sm:table-cell">Records behind it</th></tr></thead>
        <tbody>
          {rows.map((m) => (
            <tr key={m.key} className="border-b border-line/60 align-top">
              <td className="py-3 pr-4"><p className="font-semibold">{m.label}</p><p className="mt-0.5 max-w-[46ch] text-xs text-muted">{m.how}</p><p className="mt-1 text-xs sm:hidden">{m.detail}</p></td>
              <td className="py-3 pr-4"><Bar score={m.score} /></td>
              <td className="num py-3 pr-4 text-right">{m.weight}</td>
              <td className="hidden py-3 text-muted sm:table-cell">{m.detail}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollX>
  );
}

function Periods({ org, days }: { org?: string; days: number }) {
  return (
    <nav aria-label="Period" className="flex flex-wrap items-center gap-1.5 text-sm">
      <span className="text-muted">Records from the last</span>
      {PERIODS.map((p) => (
        <Link key={p} href={`/rating?${org ? `org=${org}&` : ''}days=${p}`} aria-current={p === days ? 'page' : undefined}
          className={p === days ? 'rounded-md bg-primary px-2.5 py-1 font-semibold text-white dark:bg-ink dark:text-bg' : 'rounded-md border border-line px-2.5 py-1 hover:bg-line/40'}>{p} days</Link>
      ))}
    </nav>
  );
}

export default async function RatingPage({ searchParams }: { searchParams: Promise<SP> }) {
  const u = await requireCan('ratings:read');
  const sp = await searchParams;
  const days = PERIODS.find((p) => String(p) === sp.days) ?? DEFAULT_DAYS;
  const viewAll = RATING_VIEW_ALL.includes(u.role);
  const orgId = sp.org && viewAll ? sp.org : u.orgId;

  if (viewAll && !sp.org) {
    const [rows, rv, hist] = await Promise.all([league(u, days), currentRules(), rulesHistory(u)]);
    return (
      <>
        <PageHeader title="Eco rating and ESG" description="How each collection and recycling organisation scores on the records it keeps in EcoImpact. Open one to see every measure behind its score." />
        <Periods days={days} />
        <Section title="Organisations">
          {rows.length === 0 ? <EmptyState icon={Award} title="No organisations to rate" description="Collection and recycling organisations appear here once they are active." /> : (
            <ScrollX label="Organisation ratings">
              <table className="w-full min-w-[36rem] text-left text-sm">
                <thead><tr className="border-b border-line text-muted"><th className="py-2 pr-4 font-medium">Organisation</th><th className="py-2 pr-4 font-medium">Eco rating</th><th className="py-2 pr-4 font-medium">ESG score</th><th className="py-2 text-right font-medium">Records cover</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className="border-b border-line/60">
                      <td className="py-3 pr-4"><Link className="font-semibold text-primary underline-offset-2 hover:underline dark:text-ink" href={`/rating?org=${r.id}&days=${days}`}>{r.name}</Link><p className="text-xs capitalize text-muted">{r.type}</p></td>
                      <td className="py-3 pr-4">{r.eco.rated ? <><span className="num font-bold">{r.eco.grade}</span> <span className="num">{fmt(r.eco.score)}</span> <span aria-hidden className="text-warn">{stars(r.eco.stars)}</span><span className="sr-only"> {r.eco.stars} stars</span></> : <span className="text-muted">Not rated yet</span>}</td>
                      <td className="py-3 pr-4">{r.esg.rated ? <><span className="num font-bold">{fmt(r.esg.score)}</span> <span className="text-muted">({r.esg.grade})</span></> : <span className="text-muted">Not rated yet</span>}</td>
                      <td className="num py-3 text-right">{pctText(r.eco.coverage)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollX>
          )}
        </Section>
        <Method rv={rv} history={hist} canEdit={can(u.role, 'regulator:config')} />
      </>
    );
  }

  const card = orgId ? await scorecard(u, orgId, days) : null;
  if (!card) return (<><PageHeader title="Eco rating and ESG" /><EmptyState icon={Award} title="Nothing to rate here" description="Eco ratings and ESG scores are given to collection and recycling organisations." /></>);
  const { eco, esg } = card;
  const own = u.orgId === card.org.id;
  const canIssue = own && can(u.role, 'ratings:issue');
  const [certs, tr, rv, hist] = await Promise.all([own ? recentCertificates(u) : Promise.resolve([]), trend(u, card.org.id), currentRules(), rulesHistory(u)]);
  const trendRows = tr.map((r) => ({ label: new Date(`${r.date}T00:00:00Z`).toLocaleDateString('en-KE', { day: 'numeric', month: 'short', timeZone: 'UTC' }), eco: r.eco, esg: r.esg, rebuilt: r.source === 'reconstructed', version: r.version, date: r.date }));
  const e = esg.pillars.find((p) => p.pillar === 'E')!, s = esg.pillars.find((p) => p.pillar === 'S')!, g = esg.pillars.find((p) => p.pillar === 'G')!;

  return (
    <>
      <PageHeader back={viewAll ? { href: `/rating?days=${days}`, label: 'All organisations' } : undefined} title={`Eco rating and ESG`} description={`${card.org.name}. Worked out from the records this organisation keeps in EcoImpact, as of ${fmtDate(card.asOf)}. Nothing is estimated and nothing is self-declared.`}
        actions={canIssue && (<>
          <FormDialog trigger="Issue eco rating certificate" title="Issue an eco rating certificate" description="The score is frozen with a fingerprint and a public check link, so a funder or regulator can confirm it." action={issueRatingCertificateAction} submit="Issue certificate" hidden={{ kind: 'eco', days: String(days) }} fields={[]} />
          <FormDialog trigger="Issue ESG certificate" title="Issue an ESG score certificate" description="The score is frozen with a fingerprint and a public check link, so a funder or regulator can confirm it." action={issueRatingCertificateAction} submit="Issue certificate" hidden={{ kind: 'esg', days: String(days) }} fields={[]} />
        </>)} />
      <Periods org={viewAll ? card.org.id : undefined} days={days} />
      <div className="mt-6">
        <Ledger items={[
          { label: 'Eco rating', value: eco.rated ? `${eco.grade} · ${fmt(eco.score)}` : 'Not rated', note: eco.rated ? `${stars(eco.stars)} ${eco.label}` : 'More records needed', tone: eco.rated ? 'primary' : undefined },
          { label: 'ESG score', value: esg.rated ? fmt(esg.score) : 'Not rated', note: esg.rated ? `Grade ${esg.grade}, ${esg.label}` : 'More records needed', tone: esg.rated ? 'primary' : undefined },
          { label: 'Environmental', value: fmt(e.score), note: `weight ${rv.rules.pillars.E}%` },
          { label: 'Social', value: fmt(s.score), note: `weight ${rv.rules.pillars.S}%` },
          { label: 'Governance', value: fmt(g.score), note: `weight ${rv.rules.pillars.G}%` },
        ]} />
      </div>
      {(!eco.certifiable || !esg.certifiable) && (
        <p className="mt-4 max-w-[70ch] rounded-md border border-warn/40 bg-warn-soft px-4 py-3 text-sm">
          {eco.rated || esg.rated
            ? `Part of the method has no records yet (eco rating covers ${pctText(eco.coverage)}, ESG covers ${pctText(esg.coverage)}). Scores still count the measures that do, but a certificate needs at least ${pctText(MIN_COVERAGE_TO_CERTIFY)}.`
            : `Under ${pctText(MIN_COVERAGE_TO_RATE)} of the method has records behind it, so no score is given yet. Missing evidence is never scored as zero.`}
        </p>
      )}

      <Section title="Over time" description={`Each point is the score for the ${TREND_DAYS} days up to that date. Hollow markers were rebuilt from time-stamped records; solid ones were taken on the day.`}>
        <Panel><ScoreTrend data={trendRows} />
          {trendRows.length > 0 && (
            <details className="mt-3 text-sm"><summary className="cursor-pointer text-muted">Show as a table</summary>
              <ScrollX label="Score history table"><table className="mt-2 w-full min-w-[26rem] text-left"><thead><tr className="border-b border-line text-muted"><th className="py-1.5 pr-4 font-medium">Date</th><th className="py-1.5 pr-4 font-medium">Eco rating</th><th className="py-1.5 pr-4 font-medium">ESG score</th><th className="py-1.5 pr-4 font-medium">Method</th><th className="py-1.5 font-medium">Source</th></tr></thead>
                <tbody>{[...trendRows].reverse().map((r) => <tr key={r.date} className="border-b border-line/60"><td className="num py-1.5 pr-4">{fmtDate(r.date)}</td><td className="num py-1.5 pr-4">{fmt(r.eco)}</td><td className="num py-1.5 pr-4">{fmt(r.esg)}</td><td className="num py-1.5 pr-4">v{r.version}</td><td className="py-1.5 text-muted">{r.rebuilt ? 'Rebuilt from records' : 'Taken on the day'}</td></tr>)}</tbody></table></ScrollX>
            </details>)}
          {new Set(trendRows.map((r) => r.version)).size > 1 && <p className="mt-3 text-xs text-muted">The weights changed during this period, so earlier points were worked out under an older method. The table shows which.</p>}
        </Panel>
      </Section>

      <Section title="Eco rating" description={`How well the collection and recycling work itself performs. Covers ${pctText(eco.coverage)} of the method.`}><Measures rows={eco.measures} label="Eco rating measures" /></Section>
      {(['E', 'S', 'G'] as const).map((k) => {
        const p = esg.pillars.find((x) => x.pillar === k)!;
        return <Section key={k} title={`${PILLAR_NAME[k]}: ${fmt(p.score)}`} description={`Counts for ${p.weight}% of the ESG score.`}><Measures rows={p.measures} label={`${PILLAR_NAME[k]} measures`} /></Section>;
      })}

      {own && (
        <Section title="Certificates issued" description="Each one opens a public page that shows the frozen figures and whether they still match their fingerprint.">
          {certs.length === 0 ? <p className="text-sm text-muted">None yet.{canIssue ? '' : ' An administrator can issue them.'}</p> : (
            <ul className="grid gap-2 text-sm">{certs.map((c) => <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1"><Link className="font-semibold text-primary underline dark:text-ink" href={`/reports/${c.id}`}>{c.title}</Link><span className="text-muted">{fmtDateTime(c.createdAt)}</span><Badge>{c.kind === 'eco_rating' ? 'Eco rating' : 'ESG'}</Badge></li>)}</ul>
          )}
        </Section>
      )}
      <Method rv={rv} history={hist} canEdit={can(u.role, 'regulator:config')} />
    </>
  );
}

const MEASURE_ORDER = ALLOWED;
const PILLAR_LABEL = { E: 'Environmental', S: 'Social', G: 'Governance' } as const;

function Method({ rv, history, canEdit }: { rv: RulesVersion; history: RulesVersion[]; canEdit: boolean }) {
  const r = rv.rules;
  const list = (w: Record<string, number | undefined>, keys: readonly string[]) => keys.filter((k) => (w[k] ?? 0) > 0).map((k) => `${MEASURES[k as keyof typeof MEASURES].label} ${w[k]}`).join(', ');
  const groups = [
    { id: 'eco', title: 'Eco rating', items: MEASURE_ORDER.eco.map((k) => ({ name: `eco.${k}`, label: MEASURES[k].label, value: r.eco[k] ?? 0 })) },
    ...(['E', 'S', 'G'] as const).map((p) => ({ id: p, title: `ESG: ${PILLAR_LABEL[p]} measures`, items: MEASURE_ORDER.esg[p].map((k) => ({ name: `${p}.${k}`, label: MEASURES[k].label, value: r.esg[p][k] ?? 0 })) })),
    { id: 'pillars', title: 'ESG: how the three parts combine', items: (['E', 'S', 'G'] as const).map((p) => ({ name: `pillars.${p}`, label: `${PILLAR_LABEL[p]} share`, value: r.pillars[p] })) },
  ];
  return (
    <Section title="How the scores are worked out" className="mt-10">
      <Panel>
        <div className="grid gap-6 text-sm md:grid-cols-2">
          <div className="space-y-3">
            <p>Every measure is a share of real records, from 0 to 100. A measure needs a minimum number of records before it counts. When there are too few, it is left out and its weight is shared among the measures that remain. It is never scored as zero or as full marks.</p>
            <p>A score is shown once at least {pctText(MIN_COVERAGE_TO_RATE)} of the method has records behind it. A certificate needs {pctText(MIN_COVERAGE_TO_CERTIFY)}.</p>
            <p>The pillars follow the EcoImpact compliance framework: segregation at source, recycling performance, hazardous and disposal handling, monitoring and continuous improvement, and transparent reporting. The framework does not set weights, so these are set here. Each change is saved as a new version and every certificate names the version it was issued under. <span className="font-semibold">Method in force: v{rv.version}.</span></p>
            <p><span className="font-semibold">Eco rating weights:</span> {list(r.eco, MEASURE_ORDER.eco)}.</p>
            <p><span className="font-semibold">ESG:</span> Environmental {r.pillars.E}%, Social {r.pillars.S}%, Governance {r.pillars.G}%. Environmental: {list(r.esg.E, MEASURE_ORDER.esg.E)}. Social: {list(r.esg.S, MEASURE_ORDER.esg.S)}. Governance: {list(r.esg.G, MEASURE_ORDER.esg.G)}.</p>
            <p>Fleet idling counts engine-on time at under 5 km/h beyond a {Math.round(IDLING_ALLOWANCE * 100)}% allowance. It needs trackers that report the ignition. Fuel use is not scored, because there is no honest benchmark for it across different trucks and routes.</p>
          </div>
          <div>
            <p className="mb-2 font-semibold">Grades and stars</p>
            <table className="text-left"><tbody>{GRADE_BANDS.map((b) => <tr key={b.grade} className="border-b border-line/60"><td className="num py-1.5 pr-4 font-bold">{b.grade}</td><td className="num py-1.5 pr-4">{b.min === 0 ? 'under 40' : `${b.min} and above`}</td><td className="py-1.5 pr-4 text-warn" aria-hidden>{stars(b.stars)}</td><td className="py-1.5 text-muted">{b.label}</td></tr>)}</tbody></table>
            <p className="mt-4 text-xs text-muted">The batch grade on a processing certificate is a separate, per-batch grade based on that batch&apos;s diversion rate alone. The carbon estimate page shows emissions avoided from the factor table and keeps its own advice.</p>
            <p className="mb-1 mt-5 font-semibold">Versions of the weights</p>
            <ul className="space-y-1 text-xs text-muted">{history.map((h) => <li key={h.version}><span className="num font-semibold text-ink">v{h.version}</span> {h.createdAt ? fmtDateTime(h.createdAt) : 'shipped with EcoImpact'}{h.changedBy ? `, ${h.changedBy}` : ''}. {h.note}</li>)}</ul>
          </div>
        </div>
      </Panel>
      {canEdit && (
        <details className="mt-4 rounded-md border border-line p-4">
          <summary className="cursor-pointer font-semibold">Change the weights</summary>
          <p className="mb-4 mt-2 max-w-[70ch] text-sm text-muted">Each group must add up to 100. Use 0 to switch a measure off. Saving creates version {rv.version + 1}. It changes how every organisation is scored from now on, so the change is recorded in the audit trail with your reason.</p>
          <RatingRulesForm action={setRatingRulesAction} groups={groups} nextVersion={rv.version + 1} />
        </details>
      )}
    </Section>
  );
}
