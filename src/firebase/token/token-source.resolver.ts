import { JwtFromRequestFunction } from 'passport-jwt';

import { FirebaseSessionCookieOptions } from '../interface/options.interface';
import { readCookie } from './cookie.reader';

/**
 * A token to verify together with the place it was read from.
 */
export type TokenSource = { kind: 'header' | 'cookie'; token: string };

/**
 * Chooses the token to verify: the Authorization token, the session cookie, or both ordered
 * by `sessionCookie.priority`.
 */
export class TokenSourceResolver {
  /**
   * Creates an instance of TokenSourceResolver.
   * @param extractor Function that reads the Authorization token from the request.
   * @param cookie Session cookie options. When omitted, only the Authorization token is read.
   */
  constructor(
    private readonly extractor: JwtFromRequestFunction,
    private readonly cookie?: FirebaseSessionCookieOptions,
  ) {}

  /**
   * Picks the token to verify for the request.
   * @param request The incoming HTTP request object.
   * @returns The token and its source, or `null` if the request carries neither.
   */
  resolve(request: any): TokenSource | null {
    const headerToken = this.extractor(request);
    const header: TokenSource | null = headerToken ? { token: headerToken, kind: 'header' } : null;

    if (!this.cookie) {
      return header;
    }

    const cookieToken = readCookie(request, this.cookie.name);
    const cookie: TokenSource | null = cookieToken ? { token: cookieToken, kind: 'cookie' } : null;

    return this.cookie.priority === 'cookie-first' ? (cookie ?? header) : (header ?? cookie);
  }
}
