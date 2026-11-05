/**
 * Where people go when something is wrong. Set SUPPORT_PHONE to change the number shown in the app (a Kenyan number such as 0759657590 or
 * +254759657590). public/sw.js shows the same default number on its offline page; change it there too if you change this.
 */
export const DEFAULT_SUPPORT_PHONE = '0759657590';
/** A second line, shown beside the first. Set SUPPORT_PHONE_2 to change it. Calls only: WhatsApp opens on the first number. */
export const DEFAULT_SUPPORT_PHONE_2 = '0724406054';

/** Where people write instead of calling. Set SUPPORT_EMAIL to change it. */
export const DEFAULT_SUPPORT_EMAIL = 'hello@ecoimpact.africa';

export function supportEmail(env: Record<string, string | undefined> = process.env): string {
  const raw = (env.SUPPORT_EMAIL ?? '').trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw) ? raw : DEFAULT_SUPPORT_EMAIL;
}

/** A mailto: link that opens with the subject and the first lines of the message already written. */
export const mailtoHref = (email: string, subject: string, body: string) => `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

export function supportPhone(env: Record<string, string | undefined> = process.env): string {
  const raw = (env.SUPPORT_PHONE ?? '').trim();
  return /^(\+?254|0)[17]\d{8}$/.test(raw.replace(/[\s-]/g, '')) ? raw : DEFAULT_SUPPORT_PHONE;
}

export function supportPhone2(env: Record<string, string | undefined> = process.env): string {
  const raw = (env.SUPPORT_PHONE_2 ?? '').trim();
  return /^(\+?254|0)[17]\d{8}$/.test(raw.replace(/[\s-]/g, '')) ? raw : DEFAULT_SUPPORT_PHONE_2;
}

/** 254759657590, the form WhatsApp and tel: links want. */
export function intlDigits(phone: string): string {
  const d = phone.replace(/[^\d]/g, '');
  return d.startsWith('254') ? d : '254' + d.replace(/^0/, '');
}
/** 0759 657 590, as people write it down. */
export function localDisplay(phone: string): string {
  const n = intlDigits(phone).slice(3);
  return `0${n.slice(0, 3)} ${n.slice(3, 6)} ${n.slice(6)}`;
}
export const telHref = (phone: string) => `tel:+${intlDigits(phone)}`;
export const whatsappHref = (phone: string, text: string) => `https://wa.me/${intlDigits(phone)}?text=${encodeURIComponent(text)}`;

/** The first lines of a message to support, so they know who is writing and from where without asking. */
export function helpMessage(who: { name: string; role: string; org: string | null } | null, path: string | null): string {
  const lines = ['Hello EcoImpact support, I need help.'];
  if (who) lines.push(`Name: ${who.name} (${who.role}${who.org ? `, ${who.org}` : ''})`);
  if (path) lines.push(`Page: ${path}`);
  lines.push('The problem: ');
  return lines.join('\n');
}
