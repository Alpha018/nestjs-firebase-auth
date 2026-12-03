/**
 * Reads a cookie from `request.cookies` when a cookie parser is in use, or from the raw
 * `Cookie` header otherwise. A value with a malformed escape sequence is returned as it
 * came, so a bad cookie does not turn the request into a server error.
 * @param request The incoming HTTP request object.
 * @param name Name of the cookie to read.
 * @returns The cookie value, or `undefined` if the cookie is not present.
 */
export function readCookie(request: any, name: string): undefined | string {
  const parsed = request?.cookies?.[name];
  if (typeof parsed === 'string' && parsed) {
    return parsed;
  }

  const raw = request?.headers?.cookie;
  if (typeof raw !== 'string') {
    return undefined;
  }

  for (const part of raw.split(';')) {
    const index = part.indexOf('=');
    if (index === -1 || part.slice(0, index).trim() !== name) {
      continue;
    }
    const value = part.slice(index + 1).trim();
    try {
      return decodeURIComponent(value) || undefined;
    } catch {
      return value;
    }
  }
  return undefined;
}
