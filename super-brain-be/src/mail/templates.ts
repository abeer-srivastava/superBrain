/**
 * Plain, accessible transactional emails. Every value interpolated into HTML
 * is escaped; links are built server-side from PUBLIC_APP_URL only.
 */
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function layout(title: string, paragraphs: string[], action?: { label: string; url: string }, footer?: string) {
  const html = `<!doctype html><html><body style="margin:0;background:#f5f3ee;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#141414">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:40px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:1px solid #141414">
<tr><td style="padding:32px">
<p style="margin:0 0 24px;font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#6b6b6b">SuperBrain</p>
<h1 style="margin:0 0 16px;font-size:24px;line-height:1.2">${esc(title)}</h1>
${paragraphs.map((p) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.6">${esc(p)}</p>`).join('\n')}
${action ? `<p style="margin:24px 0"><a href="${esc(action.url)}" style="display:inline-block;background:#141414;color:#ffffff;text-decoration:none;padding:12px 20px;font-size:15px">${esc(action.label)}</a></p>
<p style="margin:0 0 16px;font-size:13px;line-height:1.6;color:#6b6b6b">Or paste this link into your browser:<br><span style="word-break:break-all">${esc(action.url)}</span></p>` : ''}
${footer ? `<p style="margin:24px 0 0;padding-top:16px;border-top:1px solid #e5e2da;font-size:13px;line-height:1.6;color:#6b6b6b">${esc(footer)}</p>` : ''}
</td></tr></table></td></tr></table></body></html>`;
  const text = [title, '', ...paragraphs.flatMap((p) => [p, '']), ...(action ? [`${action.label}: ${action.url}`, ''] : []), ...(footer ? [footer] : [])].join('\n');
  return { html, text };
}

export function verifyEmailMail(p: { username: string; url: string; hours: number }) {
  return {
    subject: 'Confirm your email for SuperBrain',
    ...layout(
      'Confirm your email',
      [`Hi ${p.username}, please confirm this is your email address. It keeps your account recoverable and lets you sign in with Google or GitHub using the same address.`],
      { label: 'Confirm email', url: p.url },
      `This link expires in ${p.hours} hours. If you didn’t create a SuperBrain account, you can ignore this email.`,
    ),
  };
}

export function resetPasswordMail(p: { username: string; url: string; minutes: number }) {
  return {
    subject: 'Reset your SuperBrain password',
    ...layout(
      'Reset your password',
      [`Hi ${p.username}, someone (hopefully you) asked to reset the password for your SuperBrain account.`],
      { label: 'Choose a new password', url: p.url },
      `This link expires in ${p.minutes} minutes and can be used once. If you didn’t ask for this, ignore this email: your password won’t change.`,
    ),
  };
}

export function passwordChangedMail(p: { username: string; when: Date; resetUrl: string }) {
  return {
    subject: 'Your SuperBrain password was changed',
    ...layout(
      'Your password was changed',
      [
        `Hi ${p.username}, the password for your SuperBrain account was changed on ${p.when.toUTCString()}.`,
        'For your security, every device was signed out.',
      ],
      { label: 'Wasn’t you? Reset your password', url: p.resetUrl },
      'If you made this change, no action is needed.',
    ),
  };
}
