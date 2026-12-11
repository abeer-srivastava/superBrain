import { requestIdFor } from './request-id';

describe('requestIdFor', () => {
  it('keeps a well-formed incoming id', () => {
    expect(requestIdFor('3f2b9c1e-aaaa-bbbb-cccc-1234567890ab')).toBe('3f2b9c1e-aaaa-bbbb-cccc-1234567890ab');
    expect(requestIdFor(['abc12345', 'other'])).toBe('abc12345');
  });

  it('replaces missing, short, long or unsafe ids', () => {
    for (const bad of [undefined, '', 'short', 'x'.repeat(65), 'evil\nlog-injection', '<script>alert(1)</script>']) {
      const id = requestIdFor(bad);
      expect(id).not.toBe(bad);
      expect(id).toMatch(/^[0-9a-f-]{36}$/);
    }
  });
});
