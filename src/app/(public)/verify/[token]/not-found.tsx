import Link from 'next/link';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export default function NoRecord() {
  return (
    <div className="mx-auto max-w-xl pt-10 text-center">
      <h1 className="text-4xl">No record matches that code</h1>
      <p className="mt-3 text-muted">Check that you copied the whole code or link. Codes are case sensitive. If a printed tag will not check, the record may not have been uploaded yet, so ask the person who gave it to you.</p>
      <Link href="/verify" className={cn(buttonVariants({ variant: 'primary' }), 'mt-6')}>Try another code</Link>
    </div>
  );
}
