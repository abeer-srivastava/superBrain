import { passwordChangedMail, resetPasswordMail, verifyEmailMail } from './templates';

describe('email templates', () => {
  it('escape everything interpolated into HTML', () => {
    const m = verifyEmailMail({ username: '<img src=x onerror=alert(1)>', url: 'https://app.example/verify-email#token=a"b', hours: 24 });
    expect(m.html).not.toContain('<img src=x');
    expect(m.html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(m.html).toContain('a&quot;b');
  });

  it('include a plain-text version with the link', () => {
    const url = 'https://app.example/reset-password#token=abc';
    const m = resetPasswordMail({ username: 'ada', url, minutes: 30 });
    expect(m.text).toContain(url);
    expect(m.text).toContain('30 minutes');
    expect(passwordChangedMail({ username: 'ada', when: new Date(0), resetUrl: 'https://app.example/forgot-password' }).text).toContain('signed out');
  });
});
