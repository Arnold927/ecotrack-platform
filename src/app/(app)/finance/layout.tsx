import Link from 'next/link';
import { getUser } from '@/server/auth/session';
import { EmptyState, PageHeader } from '@/components/page';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Wallet } from 'lucide-react';

/** Books belong to one organisation. A cross-tenant account such as the platform admin has none, so say so instead of failing. */
export default async function FinanceLayout({ children }: { children: React.ReactNode }) {
  const u = await getUser();
  if (u && !u.orgId) {
    return (
      <>
        <PageHeader title="Finance" description="Invoices, bills and the ledger are kept per organisation." />
        <EmptyState icon={Wallet} title="Sign in as an organisation account" description="This account does not belong to an organisation, so it has no books of its own. Use an administrator or accountant account of the company whose finances you want to see." action={<Link href="/overview" className={cn(buttonVariants({ variant: 'secondary' }))}>Back to overview</Link>} />
      </>
    );
  }
  return children;
}
