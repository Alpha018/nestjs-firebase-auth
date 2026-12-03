import { readCookie } from './cookie.reader';

describe('readCookie', () => {
  it('prefers the parsed request.cookies value', () => {
    expect(readCookie({ headers: { cookie: 's=raw' }, cookies: { s: 'parsed' } }, 's')).toBe(
      'parsed',
    );
  });

  it('parses and decodes the Cookie header', () => {
    expect(readCookie({ headers: { cookie: 'a=1; s=abc%20def' } }, 's')).toBe('abc def');
  });

  it('falls back to the raw value on a malformed escape', () => {
    expect(readCookie({ headers: { cookie: 's=%E0%A4%A' } }, 's')).toBe('%E0%A4%A');
  });

  it('keeps "=" inside the value', () => {
    expect(readCookie({ headers: { cookie: 's=a=b' } }, 's')).toBe('a=b');
  });

  it.each([
    ['missing name', { headers: { cookie: 'a=1' } }],
    ['empty value', { headers: { cookie: 's=' } }],
    ['no headers', {}],
    ['non-string header', { headers: { cookie: ['s=1'] } }],
  ])('returns undefined for %s', (_label, request) => {
    expect(readCookie(request, 's')).toBeUndefined();
  });
});
