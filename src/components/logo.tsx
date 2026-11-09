import Image from 'next/image';
import { cn } from '@/lib/utils';

/**
 * The Eco Africa Impact Systems logo: the Africa map with the recycling symbol, and the name beside it.
 * It is a transparent image. On a dark background it is drawn all white, so one file serves both.
 * `tone="light"` forces the white version for a panel that is always dark, such as the sign-in side panel.
 */
const FILTER_DARK = 'dark:brightness-0 dark:invert';
const FILTER_LIGHT = 'brightness-0 invert';

/** The map and recycling symbol on their own, for the collapsed sidebar. */
export function LogoMark({ className, tone = 'auto' }: { className?: string; tone?: 'auto' | 'light' }) {
  return (
    <Image src="/brand/logo-mark.webp" alt="" width={183} height={150} unoptimized priority
      className={cn('h-8 w-auto', tone === 'light' ? FILTER_LIGHT : FILTER_DARK, className)} />
  );
}

/** The full logo. `className` can set the height (for example `h-12`) or scale it. */
export function Wordmark({ className, tone = 'auto' }: { className?: string; tone?: 'auto' | 'light' }) {
  return (
    <Image src="/brand/logo.webp" alt="Eco Africa Impact Systems" width={504} height={150} unoptimized priority
      className={cn('h-10 w-auto', tone === 'light' ? FILTER_LIGHT : FILTER_DARK, className)} />
  );
}
