export function LegalPage({ title, updated, children }: { title: string; updated: string; children: React.ReactNode }) {
  return (
    <article className="mx-auto max-w-2xl py-8">
      <h1 className="text-3xl">{title}</h1>
      <p className="mt-1 text-sm text-muted">Last updated {updated}</p>
      <div className="legal mt-8 grid gap-6 text-[0.95rem] leading-relaxed [&_h2]:text-xl [&_h2]:mt-2 [&_ul]:grid [&_ul]:gap-1.5 [&_ul]:pl-5 [&_ul]:list-disc">{children}</div>
    </article>
  );
}
