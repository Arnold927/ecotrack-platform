/**
 * Pages worth keeping on a phone for use with no signal, and the first part of their address.
 * Keep this in step with FIELD in public/sw.js, which is the copy that actually decides what is stored.
 * The help pages are public, so keeping them is harmless, and the field guide is most needed when there is no signal.
 * Finance, HR, admin and similar pages are never stored: they hold other people's money and details, and a shared phone should not keep them.
 */
export const FIELD_PREFIXES = ['collect', 'collections', 'facilities', 'routes', 'bins', 'community', 'portal', 'help'] as const;
export const isFieldPath = (p: string) => FIELD_PREFIXES.some((x) => p === `/${x}` || p.startsWith(`/${x}/`));
