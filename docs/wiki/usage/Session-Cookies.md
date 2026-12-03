# Session Cookies

The library can authenticate requests with a Firebase session cookie instead of, or alongside, the `Authorization: Bearer` header. Cookie sessions work with or without [[multi-tenancy|Multi-Tenancy]].

## ID tokens and session cookies

Firebase issues two different credentials, and they are verified in different ways:

| | ID token | Session cookie |
| :--- | :--- | :--- |
| Lifetime | One hour | From 5 minutes up to 14 days, chosen by you |
| Created by | The Firebase client SDK | Your server, from a fresh ID token |
| Sent as | `Authorization: Bearer <token>` | A cookie |
| Verified with | `verifyIdToken` | `verifySessionCookie` |

`verifyIdToken` rejects a session cookie, so a custom `extractor` that reads a cookie is not enough. The guard has to know where the credential came from to choose the right verification, and the `sessionCookie` option provides that.

## Enabling cookie sessions

```typescript
FirebaseAdminModule.forRoot({
  base64: process.env.FIREBASE_SERVICE_ACCOUNT_BASE64,
  auth: {
    config: {
      sessionCookie: {
        name: '__session',
        priority: 'header-first',
        checkRevoked: true,
      },
    },
  },
});
```

| Option | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `name` | `string` | none, required | Name of the cookie that carries the session cookie. |
| `priority` | `'header-first' \| 'cookie-first'` | `'header-first'` | Which credential is used when a request has both. |
| `checkRevoked` | `boolean` | value of `auth.config.checkRevoked`, then `false` | Checks whether the session cookie was revoked. Adds one Firebase call per request. |

Without `sessionCookie`, nothing changes: only the `Authorization` header is read.

## What the guard does

1. Reads the Authorization token with the configured `extractor`, which is the Bearer header by default.
2. Reads the cookie named in `sessionCookie.name`.
3. Picks one according to `priority`. With `header-first` the header wins and the cookie is the fallback. With `cookie-first` it is the other way around.
4. Verifies a header token with `verifyIdToken` and a cookie with `verifySessionCookie`.
5. Rejects the request with 401 `FIREBASE_AUTH_TOKEN_NOT_FOUND` when neither is present.

If the chosen credential is invalid, the request fails. The guard does not fall back to the other credential, because that would let an expired header token be silently replaced by an older cookie.

Roles, claims, policies and `@FirebaseUser()` work the same way with either credential, because both produce the same decoded token.

### How the cookie is read

The guard looks at `request.cookies[name]` first, which is filled by `cookie-parser`. If that is empty it parses the raw `Cookie` header itself, so no extra package is needed. When a name appears twice in the header, the first value is used. A value with a malformed percent escape is passed through unchanged instead of raising an error.

### Errors

| Situation | Result |
| :--- | :--- |
| No header token and no cookie | 401 `FIREBASE_AUTH_TOKEN_NOT_FOUND` |
| Cookie expired | 401 `FIREBASE_AUTH_TOKEN_EXPIRED` |
| Cookie revoked (needs `checkRevoked`) | 401 `FIREBASE_AUTH_TOKEN_REVOKED` |
| Cookie malformed or from another project | 401 `FIREBASE_AUTH_TOKEN_INVALID` |
| Cookie belongs to another tenant | 401 `FIREBASE_AUTH_TENANT_MISMATCH` |

## Creating the session

The library does not ship login or logout routes, because every application sets cookies differently. It gives you the provider methods to build them.

The usual flow:

1. The client signs in with the Firebase client SDK and gets an ID token.
2. The client sends the ID token to a public route of your API.
3. The route exchanges it for a session cookie and sets the cookie on the response.
4. From then on the browser sends the cookie automatically, and the guard verifies it.

```typescript
import { Body, Controller, Post, Res } from '@nestjs/common';
import { FirebaseProvider } from '@alpha018/nestjs-firebase-auth';
import type { Response } from 'express';

const FOURTEEN_DAYS_MS = 14 * 24 * 60 * 60 * 1000;

@Controller('session')
export class SessionController {
  constructor(private readonly firebase: FirebaseProvider) {}

  @Post()
  async login(@Body('idToken') idToken: string, @Res({ passthrough: true }) res: Response) {
    const cookie = await this.firebase.createSessionCookie(idToken, FOURTEEN_DAYS_MS);

    res.cookie('__session', cookie, {
      maxAge: FOURTEEN_DAYS_MS,
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: '/',
    });

    return { status: 'ok' };
  }

  @Post('logout')
  logout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie('__session', { path: '/' });
    return { status: 'ok' };
  }
}
```

`createSessionCookie(idToken, expiresInMs, tenantId?)` takes the lifetime in milliseconds. Firebase accepts values between 5 minutes and 14 days. Keep the cookie's `maxAge` equal to that lifetime so the browser and Firebase agree on when it ends.

Firebase recommends two things for the login route:

- Exchange only tokens from a recent sign-in, for example by checking `auth_time` in the decoded ID token, so a stolen old token cannot start a long session.
- Keep the route short and public. It must not sit behind the guard, because the caller has no session yet.

### Logging out for real

Clearing the cookie only removes it from that browser. A copy of the cookie stays valid until it expires. To end the session on the server too, revoke the user's refresh tokens and enable `checkRevoked`:

```typescript
const decoded = await this.firebase.verifySessionCookie(cookie, false);
await this.firebase.authFor().revokeRefreshTokens(decoded.uid);
```

With `checkRevoked: true`, every copy of the cookie then fails with `FIREBASE_AUTH_TOKEN_REVOKED`. For a tenant user, use `authFor(tenantId)` instead of `authFor()`.

## Cookie sessions with tenants

When the `tenant` option is configured, the resolved tenant is passed to the verification, so the cookie is checked against that tenant. Create the cookie with the same tenant:

```typescript
const cookie = await this.firebase.createSessionCookie(idToken, FOURTEEN_DAYS_MS, tenantId);
```

The ID token must have been issued for that tenant, otherwise Firebase refuses to exchange it. Validate the tenant id against your `allowed` list in the login route as well, since that route runs outside the guard. With an enum, a check like `Object.values(Tenant).includes(tenantId)` is enough.

## Security notes

| Topic | Guidance |
| :--- | :--- |
| `HttpOnly` | Always set it, so scripts in the page cannot read the cookie. |
| `Secure` | Always set it in production, so the cookie only travels over HTTPS. |
| `SameSite` | Use `lax` or `strict`. Browsers send cookies automatically, so cookie auth is exposed to CSRF. |
| CSRF | Add a CSRF token or an origin check on routes that change state, especially if you need `SameSite=None` for a cross-site frontend. |
| Lifetime | A longer session needs `checkRevoked`, or a way to end it, to be safe. |
| Cookie name | Firebase Hosting in front of Cloud Functions or Cloud Run forwards only a cookie called `__session`. Use that name there. |

Bearer tokens are not exposed to CSRF, because the browser does not attach them on its own. If an API serves both browsers and mobile or server clients, `header-first` lets the non-browser clients keep using the header.
