import * as React from 'react';
import { Check, AlertTriangle } from 'lucide-react';
import { cn } from '@/lib/utils';

export type ChainStep = {
  label: string;
  state: 'done' | 'current' | 'todo' | 'problem';
  detail?: string;   // weight or actor
  time?: string;
};

/**
 * Chain-of-custody ribbon. The one place where the product's promise is drawn:
 * every kilogram is collected, manifested, weighed, processed and verified.
 * Filled nodes are completed, an amber node is where the load is now.
 */
export function ChainRibbon({ steps, className }: { steps: ChainStep[]; className?: string }) {
  return (
    <ol className={cn('grid gap-4 md:grid-flow-col md:auto-cols-fr md:gap-0', className)} aria-label="Chain of custody">
      {steps.map((s, i) => {
        const last = i === steps.length - 1;
        const prevDone = i > 0 && steps[i - 1].state === 'done';
        return (
          <li key={s.label} className="relative flex gap-3 md:flex-col md:gap-2" aria-current={s.state === 'current' ? 'step' : undefined}>
            <div className="relative flex items-center md:h-6">
              {/* connector to previous step */}
              {i > 0 && <span aria-hidden className={cn('absolute right-1/2 top-3 hidden h-0.5 w-full md:block', prevDone ? 'bg-primary' : 'border-t-2 border-dashed border-line-strong bg-transparent h-0')} />}
              <span className={cn(
                'relative z-10 flex size-6 shrink-0 items-center justify-center rounded-full border-2 text-primary-fg',
                s.state === 'done' && 'border-primary bg-primary',
                s.state === 'current' && 'border-action bg-action text-action-fg',
                s.state === 'todo' && 'border-line-strong bg-surface',
                s.state === 'problem' && 'border-danger bg-danger',
              )}>
                {s.state === 'done' && <Check className="size-3.5" strokeWidth={3} />}
                {s.state === 'problem' && <AlertTriangle className="size-3.5" />}
                {s.state === 'current' && <span className="size-2 rounded-full bg-action-fg" />}
              </span>
              {!last && <span aria-hidden className={cn('absolute left-3 top-6 -z-0 h-[calc(100%+1rem)] w-0.5 md:hidden', s.state === 'done' ? 'bg-primary' : 'bg-line-strong')} />}
            </div>
            <div className="min-w-0 md:pr-3">
              <p className={cn('text-sm font-semibold', s.state === 'todo' ? 'text-faint' : 'text-ink')}>{s.label}</p>
              {s.detail && <p className="num text-sm text-muted">{s.detail}</p>}
              {s.time && <p className="text-xs text-faint">{s.time}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
