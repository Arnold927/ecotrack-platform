'use client';
import * as React from 'react';
import Link from 'next/link';
import { ActionForm, FormField, SubmitButton } from '@/components/action-form';
import { Input } from '@/components/ui/form';
import { loginAction } from '@/app/actions/auth';

const DEMO = [
  ['Operator admin', 'administrator@ecotrack.test'], ['Collector', 'collector@ecotrack.test'], ['Recycler', 'recycler@ecotrack.test'],
  ['City officer', 'municipality@ecotrack.test'], ['NEMA officer', 'nema@ecotrack.test'], ['Producer', 'producer@ecotrack.test'],
  ['NGO partner', 'ngo@ecotrack.test'], ['Funder', 'funder@ecotrack.test'], ['Client', 'client@ecotrack.test'], ['Resident', 'resident@ecotrack.test'],
] as const;

export function LoginForm({ next, demo }: { next?: string; demo: boolean }) {
  const email = React.useRef<HTMLInputElement>(null);
  const pw = React.useRef<HTMLInputElement>(null);
  const fill = (e: string) => { if (email.current && pw.current) { email.current.value = e; pw.current.value = 'EcoTrack#2026'; pw.current.focus(); } };
  return (
    <>
      <ActionForm inlineError action={loginAction} className="mt-8">
        {next && <input type="hidden" name="next" value={next} />}
        <FormField name="email" label="Email"><Input ref={email} type="email" autoComplete="username" autoFocus inputMode="email" /></FormField>
        <FormField name="password" label="Password"><Input ref={pw} type="password" autoComplete="current-password" /></FormField>
        <SubmitButton size="lg" variant="primary" pendingLabel="Signing in">Sign in</SubmitButton>
        <Link href="/forgot" className="text-sm text-muted hover:text-ink">Forgot your password?</Link>
      </ActionForm>
      {demo && (
        <div className="mt-10 border-t border-line pt-6">
          <p className="text-sm font-medium">Demo accounts</p>
          <p className="mt-0.5 text-sm text-muted">Pick a role to fill the form. The password is EcoTrack#2026.</p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {DEMO.map(([label, e]) => <button key={e} type="button" onClick={() => fill(e)} className="rounded border border-line-strong px-2.5 py-1 text-sm hover:bg-sunken">{label}</button>)}
          </div>
        </div>
      )}
    </>
  );
}
