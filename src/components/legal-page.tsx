import { TriangleAlert } from 'lucide-react';
import { legal } from '@/lib/legal';

export function LegalPage({ title, updated, children }: { title: string; updated: string; children: React.ReactNode }) {
  const l = legal();
  return (
    <article className="mx-auto max-w-2xl py-8">
      {!l.reviewed && (
        <p role="note" className="mb-6 flex items-start gap-2 rounded border border-warn/40 bg-warn-soft px-3 py-2 text-sm">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          <span><strong>Draft.</strong> This text has not been reviewed by a lawyer yet and is not final.{!l.complete && ' Company details in [square brackets] are still to be filled in.'}</span>
        </p>
      )}
      <h1 className="text-3xl">{title}</h1>
      <p className="mt-1 text-sm text-muted">Last updated {updated}</p>
      <div className="legal mt-8 grid gap-6 text-[0.95rem] leading-relaxed [&_h2]:text-xl [&_h2]:mt-2 [&_ul]:grid [&_ul]:gap-1.5 [&_ul]:pl-5 [&_ul]:list-disc">{children}</div>
    </article>
  );
}
