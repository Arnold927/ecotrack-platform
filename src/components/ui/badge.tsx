import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn, STREAM_BG, STREAM_LABEL, type StreamKey } from '@/lib/utils';

const badge = cva('inline-flex items-center gap-1.5 rounded-sm px-1.5 py-0.5 text-xs font-medium whitespace-nowrap', {
  variants: {
    tone: {
      neutral: 'bg-sunken text-muted',
      ok: 'bg-ok-soft text-ok',
      warn: 'bg-warn-soft text-warn',
      danger: 'bg-danger-soft text-danger',
      info: 'bg-info-soft text-info',
      primary: 'bg-primary-soft text-primary dark:text-ink',
    },
  },
  defaultVariants: { tone: 'neutral' },
});

export function Badge({ className, tone, ...p }: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badge>) {
  return <span className={cn(badge({ tone }), className)} {...p} />;
}

/** Stream chip: a colour square plus the name, so colour is never the only signal. */
export function StreamTag({ stream, className }: { stream: StreamKey; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-sm', className)}>
      <span aria-hidden className={cn('size-2.5 rounded-[2px]', STREAM_BG[stream])} />
      {STREAM_LABEL[stream]}
    </span>
  );
}

const STATUS_TONE: Record<string, VariantProps<typeof badge>['tone']> = {
  verified: 'ok', approved: 'ok', active: 'ok', paid: 'ok', done: 'ok', resolved: 'ok', completed: 'ok', delivered: 'ok', processed: 'info', operational: 'ok', issued: 'ok', passed: 'ok', open: 'info',
  pending: 'warn', draft: 'neutral', in_transit: 'info', submitted: 'info', under_review: 'warn', planned: 'neutral', scheduled: 'info', overdue: 'danger', sent: 'info', partial: 'warn',
  disputed: 'danger', rejected: 'danger', suspended: 'danger', cancelled: 'neutral', failed: 'danger', expired: 'danger', revoked: 'danger', closed: 'neutral',
  collected: 'neutral', received: 'info', high: 'danger', medium: 'warn', low: 'neutral', critical: 'danger',
  notice_issued: 'warn', penalty_invoiced: 'warn', escalated: 'danger', conditional: 'warn', fail: 'danger', pass: 'ok', more_info: 'warn', acknowledged: 'info', assigned: 'info', in_progress: 'info',
  new: 'warn', urgent: 'danger', normal: 'neutral', renewed: 'neutral', minor: 'neutral', major: 'warn', waived: 'neutral', upcoming: 'info', paid_partial: 'warn', partially_paid: 'warn', void: 'neutral', discarded: 'neutral',
  achieved: 'ok', on_track: 'ok', behind: 'warn', no_data: 'neutral', missed: 'danger', major_nc: 'danger', minor_nc: 'warn', observation: 'neutral', opportunity: 'info',
  internal_audit: 'neutral', external_audit: 'info', management_review: 'primary', good: 'ok', fair: 'warn', poor: 'danger',
  confirmed: 'ok', declared: 'warn', returned: 'danger', prepared: 'neutral', treated: 'info', retired: 'neutral', soon: 'warn', estimated: 'warn', measured: 'ok',
  accepted: 'ok', declined: 'neutral', full: 'warn', sold: 'neutral', listed: 'info', redeemed: 'ok', available: 'ok', maintenance: 'warn', reconciled: 'ok', unmatched: 'warn',
};
export const statusLabel = (s: string) => s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  return <Badge tone={STATUS_TONE[status] ?? 'neutral'} className={className}>{statusLabel(status)}</Badge>;
}
