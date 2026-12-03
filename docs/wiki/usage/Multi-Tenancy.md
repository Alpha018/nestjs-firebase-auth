# Multi-Tenancy

The library supports Identity Platform multi-tenancy: several groups of users (tenants) that live inside a single Firebase project and share one service account.

Related pages: [[Session Cookies|Session-Cookies]] for cookie-based sessions, which work with or without tenants, and [[Multi-Tenancy Strategies|Multi-Tenancy-Strategies]] for choosing between Identity Platform tenants and one set of credentials per tenant.

## What a tenant is

Identity Platform lets you split the user pool of one Firebase project into tenants. Each tenant has its own users, sign-in providers and settings, and a user created in one tenant does not exist in another, even with the same email address.

A tenant has two identifiers that are easy to confuse:

| Field | Example | Who sets it | Used by this library |
| :--- | :--- | :--- | :--- |
| `tenantId` | `acme-a1b2c` | Firebase, when the tenant is created | Yes |
| `displayName` | `Acme Corp` | You | No |

Everywhere this library asks for a tenant, it means the `tenantId`. That includes the value your resolver returns, the entries in `allowed`, and the claim `firebase.tenant` inside every token issued to a tenant user.

> [!NOTE]
> Multi-tenancy requires Identity Platform. Upgrade the project in the Google Cloud console before creating tenants. Projects that only use the basic Firebase Authentication cannot create them.

## How it works

Without the `tenant` option the guard verifies tokens at project level, exactly as before. With it, the guard does the following on each request:

1. Calls your `resolver` to get a tenant id from the request, for example from a header or the subdomain.
2. Checks that id against `allowed`. An id that is not allowed is rejected with 403 before Firebase is called.
3. Verifies the token with the tenant-aware Auth of that tenant (`authForTenant`). Firebase rejects a token that was issued for a different tenant.
4. Compares the `firebase.tenant` claim of the verified token with the resolved id and checks it against `allowed` again.
5. Stores the token's tenant in the request so `@FirebaseTenant()` can read it.

The tenant from the request only selects which tenant the token is checked against. Once the token is verified, its own tenant claim decides everything else.

## Configuration

```typescript
import { Module } from '@nestjs/common';
import { FirebaseAdminModule } from '@alpha018/nestjs-firebase-auth';

export enum Tenant {
  Acme = 'acme-a1b2c',
  Globex = 'globex-d3e4f',
}

@Module({
  imports: [
    FirebaseAdminModule.forRoot({
      base64: process.env.FIREBASE_SERVICE_ACCOUNT_BASE64,
      auth: {
        config: {
          tenant: {
            resolver: (req) => req.headers['x-tenant-id'],
            allowed: Object.values(Tenant),
            required: true,
          },
        },
      },
    }),
  ],
})
export class AppModule {}
```

Build `allowed` from a string enum with `Object.values`, as above, instead of writing a `string[]` by hand. The enum gives each tenant a readable name, keeps the ids in one place, and the same type can be used in controllers and services. See [An enum for your tenants](#an-enum-for-your-tenants).

### Options

| Option | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `resolver` | `(request) => string \| null \| undefined` (sync or async) | none, required | Returns the tenant id for the request. |
| `allowed` | `string[] \| ((id: string) => boolean \| Promise<boolean>)` | none, required | Tenant ids the guard accepts, as a list or a predicate. Recommended: `Object.values(YourTenantEnum)`. |
| `required` | `boolean` | `false` | Rejects with 403 when the resolver returns no tenant. |

### Why `allowed` is required

The Admin SDK keeps one tenant-aware instance in memory for every tenant id it receives. If the id comes from a header and nothing checks it, a client without an account could send a different id on every request and make the process grow. `allowed` closes that gap, because ids outside the list are rejected before the SDK sees them.

### Choosing a resolver

The resolver is plain code, so use whatever identifies the tenant in your application:

```typescript
// Header
resolver: (req) => req.headers['x-tenant-id'],

// Subdomain: acme.example.com
resolver: (req) => req.hostname.split('.')[0],

// Subdomain translated to a tenant id
resolver: (req) => TENANT_BY_SUBDOMAIN[req.hostname.split('.')[0]],

// Asynchronous lookup
resolver: async (req) => tenantsRepo.idForHost(req.hostname),
```

If your clients use a friendly name such as `acme`, translate it to the `tenantId` inside the resolver. The value that comes out of it is the one compared with `allowed` and with the token.

### An enum for your tenants

A string enum gives every tenant a readable name in your code and doubles as the `allowed` list, as in the configuration above. Use the same enum in controllers and services:

```typescript
@Get('settings')
@Auth()
settings(@FirebaseTenant() tenant: Tenant) {
  return this.settingsService.forTenant(tenant);
}
```

- Use a string enum. `Object.values` on a numeric enum also returns the member names, because TypeScript builds a reverse mapping for those.
- The value of each member must be the `tenantId`, not the `displayName`.

The library only sees strings, so an `as const` object works just as well. When the list of tenants changes at runtime, pass a predicate to `allowed` rather than a fixed list:

```typescript
allowed: async (tenantId) => tenantsRepo.exists(tenantId),
```

## Request outcomes

| Situation | Result |
| :--- | :--- |
| Resolver returns an allowed id and the token belongs to that tenant | Request continues. |
| Resolver returns an id that is not allowed | 403 `FIREBASE_AUTH_TENANT_NOT_ALLOWED`, before any verification. |
| Resolver returns nothing and `required` is `true` | 403 `FIREBASE_AUTH_TENANT_NOT_ALLOWED`. |
| Resolver returns nothing and `required` is `false` | The token is verified at project level, then its tenant claim must be allowed. |
| Token was issued for a different tenant than the resolved one | 401 `FIREBASE_AUTH_TENANT_MISMATCH`. |
| Token has a tenant claim that is not in `allowed` | 403 `FIREBASE_AUTH_TENANT_NOT_ALLOWED`. |
| Token is missing, invalid, expired or revoked | The same 401 errors as without tenants. |

The guard never replaces a missing tenant with a default one.

## Roles and claims inside a tenant

Users of a tenant live in that tenant, so the guard looks them up there. When `useLocalDecode` is `false`, role and claim checks call `getUser` on the tenant-aware Auth of the token's tenant. When it is `true` they read the values from the token, as usual.

This only applies when the `tenant` option is configured. Without it, lookups happen at project level as before.

`FirebaseProvider` accepts an optional tenant id on the methods that write claims, so you can manage the users of a tenant from your own services:

```typescript
await firebaseProvider.setClaimsRoleBase(uid, [AppRole.ADMIN], Tenant.Acme);
await firebaseProvider.setClaimsPermissionBase(uid, ['reports:read'], Tenant.Acme);
```

Calls that omit the tenant argument behave as they always did.

## Reading the tenant

`@FirebaseTenant()` returns the tenant of the authenticated user, taken from the verified token. It is `undefined` when the user does not belong to a tenant. The route must be protected by `@Auth()` or `@Roles()`, and the `tenant` option must be configured.

```typescript
@Get('whoami')
@Auth()
whoami(@FirebaseUser() user: DecodedIdToken, @FirebaseTenant() tenant?: string) {
  return { uid: user.uid, tenant };
}
```

## Provider helpers

| Method | Description |
| :--- | :--- |
| `authFor(tenantId?)` | Returns the project-level Auth, or the tenant-aware Auth when an id is given. |
| `getClaimsRoleBase(user, localDecode, tenantId?)` | Reads roles, from the token or from the tenant's user record. |
| `getClaimsPermissionBase(user, localDecode, tenantId?)` | Reads fine-grained claims in the same way. |
| `setClaimsBase`, `setClaimsRoleBase`, `setClaimsPermissionBase` | Each takes the tenant id as the last argument. |
| `createSessionCookie(idToken, expiresInMs, tenantId?)` | See [[Session Cookies|Session-Cookies]]. |
| `verifySessionCookie(cookie, checkRevoked, tenantId?)` | See [[Session Cookies|Session-Cookies]]. |

## Signing in on the client

The client has to tell Firebase which tenant the user belongs to before signing in. With the web SDK that means setting the tenant on the Auth instance first:

```typescript
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';

const auth = getAuth();
auth.tenantId = 'acme-a1b2c';
const credential = await signInWithEmailAndPassword(auth, email, password);
const idToken = await credential.user.getIdToken();
```

The token that comes back carries the tenant in `firebase.tenant`. Send it to your API with the matching tenant id, and the guard will accept it only if both agree.

## Creating tenants

Tenants can be created in the Google Cloud console or with the Admin SDK:

```typescript
const tenant = await firebaseProvider.auth.tenantManager().createTenant({
  displayName: 'Acme Corp',
  emailSignInConfig: { enabled: true, passwordRequired: true },
});

console.log(tenant.tenantId); // the value to put in `allowed`
```

## Troubleshooting

| Symptom | Likely cause |
| :--- | :--- |
| 403 `TENANT_NOT_ALLOWED` on every request | The resolver returns the `displayName`, or an id that is not in `allowed`. |
| 401 `TENANT_MISMATCH` | The client signed in against a different tenant than the one it sends to the API. |
| 401 `TOKEN_INVALID` for a tenant user | The token was issued by a different Firebase project than the one the service account belongs to. |
| `user-not-found` when setting claims for a tenant user | The tenant id was not passed, so the lookup ran at project level, where that user does not exist. |
| Works for one tenant only | `allowed` holds a single id, or the resolver returns a fixed value. |
