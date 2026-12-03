import { TokenSourceResolver } from './token-source.resolver';

describe('TokenSourceResolver', () => {
  const request = { headers: { cookie: 'session=c' } };
  const header = (token: string | null) => jest.fn().mockReturnValue(token);

  it('returns the header token when no cookie is configured', () => {
    const extractor = header('h');
    expect(new TokenSourceResolver(extractor).resolve(request)).toEqual({
      kind: 'header',
      token: 'h',
    });
    expect(extractor).toHaveBeenCalledWith(request);
  });

  it('ignores cookies when no cookie is configured', () => {
    expect(new TokenSourceResolver(header(null)).resolve(request)).toBeNull();
  });

  it('is header-first by default and falls back to the cookie', () => {
    const cookie = { name: 'session' };
    expect(new TokenSourceResolver(header('h'), cookie).resolve(request)?.kind).toBe('header');
    expect(new TokenSourceResolver(header(null), cookie).resolve(request)).toEqual({
      kind: 'cookie',
      token: 'c',
    });
  });

  it('cookie-first prefers the cookie and falls back to the header', () => {
    const cookie = { priority: 'cookie-first' as const, name: 'session' };
    expect(new TokenSourceResolver(header('h'), cookie).resolve(request)?.kind).toBe('cookie');
    expect(new TokenSourceResolver(header('h'), cookie).resolve({ headers: {} })?.kind).toBe(
      'header',
    );
  });

  it('returns null when neither source has a token', () => {
    expect(new TokenSourceResolver(header(null), { name: 'x' }).resolve(request)).toBeNull();
  });
});
