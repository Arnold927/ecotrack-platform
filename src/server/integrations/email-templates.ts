import { ROLE_LABEL, type Role } from '../rbac';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function wrap(heading: string, paragraphs: string[], link: { url: string; label: string }, footer: string) {
  const html = `<!doctype html><html><body style="margin:0;background:#f4f6f5;font-family:Segoe UI,Arial,sans-serif;color:#14231c">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="520" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:12px;padding:32px">
<tr><td><p style="margin:0 0 20px;font-size:14px;font-weight:600;color:#1f6f4a">EcoImpact</p>
<h1 style="margin:0 0 16px;font-size:20px;line-height:1.3">${esc(heading)}</h1>
${paragraphs.map((p) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.55">${esc(p)}</p>`).join('')}
<p style="margin:24px 0"><a href="${esc(link.url)}" style="background:#1f6f4a;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;font-size:15px;font-weight:600;display:inline-block">${esc(link.label)}</a></p>
<p style="margin:0 0 8px;font-size:13px;color:#4b5f55">If the button does not work, copy this address into your browser:</p>
<p style="margin:0 0 20px;font-size:13px;word-break:break-all;color:#4b5f55">${esc(link.url)}</p>
<p style="margin:0;font-size:13px;color:#4b5f55">${esc(footer)}</p></td></tr></table></td></tr></table></body></html>`;
  const text = `${heading}\n\n${paragraphs.join('\n\n')}\n\n${link.label}:\n${link.url}\n\n${footer}`;
  return { text, html };
}

export function inviteEmail(p: { orgName: string; role: Role; invitedBy: string; url: string }) {
  const role = ROLE_LABEL[p.role] ?? p.role;
  return {
    subject: `${p.invitedBy} invited you to ${p.orgName} on EcoImpact`,
    ...wrap(`Join ${p.orgName} on EcoImpact`, [`${p.invitedBy} has invited you to join ${p.orgName} as ${/^[aeiou]/i.test(role) ? 'an' : 'a'} ${role.toLowerCase()}.`, 'Choose your name and a password to start. The link works for 7 days and can be used once.'], { url: p.url, label: 'Accept the invitation' }, 'If you were not expecting this invitation, you can ignore this email.'),
  };
}

export function resetEmail(p: { url: string; byAdmin?: boolean }) {
  return {
    subject: 'Reset your EcoImpact password',
    ...wrap('Choose a new password', [p.byAdmin ? 'An administrator at your organisation sent you this link so you can set a new password.' : 'We received a request to reset the password for your EcoImpact account.', 'The link works for one hour and can be used once.'], { url: p.url, label: 'Choose a new password' }, 'If you did not ask for this, ignore this email. Your password will not change.'),
  };
}
