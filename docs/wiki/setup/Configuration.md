# Configuration

To use `nestjs-firebase-auth`, you need to import the `FirebaseAdminModule` into your root `AppModule`.

## Basic Configuration

You can configure the module synchronously using `forRoot`. This is suitable for simple setups or testing.

```typescript
import { Module } from '@nestjs/common';
import { FirebaseAdminModule } from '@alpha018/nestjs-firebase-auth';

@Module({
  imports: [
    FirebaseAdminModule.forRoot({
      base64: 'YOUR_BASE64_ENCODED_SERVICE_ACCOUNT_JSON',
    }),
  ],
})
export class AppModule {}
```

## Asynchronous Configuration

For production applications, it's recommended to use `ConfigService` to load secrets securely. Use `forRootAsync`:

```typescript
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { FirebaseAdminModule } from '@alpha018/nestjs-firebase-auth';
import { ExtractJwt } from 'passport-jwt';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    FirebaseAdminModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        // You can use a base64 encoded string of the service account JSON
        base64: configService.get<string>('FIREBASE_SERVICE_ACCOUNT_BASE64'),
        auth: {
           config: {
             checkRevoked: true,
             validateRole: true,
             rolesClaimKey: 'roles', // Default is 'roles'
             extractor: ExtractJwt.fromAuthHeaderAsBearerToken(),
           }
        }
      }),
    }),
  ],
})
export class AppModule {}
```

## Options Reference

| Option | Type | Description |
| :--- | :--- | :--- |
| `base64` | `string` | Base64 encoded Service Account JSON. Exclusive with `options`. |
| `options` | `AppOptions` | Firebase Admin `AppOptions` (use this if not using `base64`). |
| `auth.config` | `object` | Authentication configuration settings. |

### Auth Config (`auth.config`)

| Option | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `checkRevoked` | `boolean` | `false` | Whether to check if the ID token has been revoked by the user (requires extra network call). |
| `validateRole` | `boolean` | `false` | If true, enables role validation logic via `@Roles` decorator. |
| `rolesClaimKey` | `string` | `'roles'` | The key in the Custom Claims object that holds the user's role(s). |
| `claimsClaimKey` | `string` | `'permissions'` | The key in the Custom Claims object that holds the user's fine-grained claims, used by `@RequireClaims()`. Separate from `rolesClaimKey`, so roles and claims never collide even though both live in the same Custom Claims object. |
| `useLocalDecode` | `boolean` | `false` | If true, the guard reads roles and claims directly from the decoded token payload instead of calling `getUser()` to fetch the user record's custom claims. The default (`false`) adds one Firebase round-trip per request on `@Roles()` and `@RequireClaims()` routes; `true` avoids it but serves values that stay stale until the client's token is refreshed. Applies to both `FirebaseGuard` and `ClaimsGuard`. Supersedes `useLocalRoles` (if both are set, this one wins). |
| `useLocalRoles` | `boolean` | `false` | (deprecated, use `useLocalDecode`) If true, the guard reads roles directly from the decoded token payload instead of calling `getUser()` to fetch the user record's custom claims. The default (`false`) adds one Firebase round-trip per request on `@Roles()` routes; `true` avoids it but serves roles that stay stale until the client's token is refreshed. Also applies to `@RequireClaims()` routes via `ClaimsGuard`. |
| `extractor` | `JwtFromRequestFunction` | `Bearer Token` | Custom JWT extractor function (from `passport-jwt`). |
| `tenant` | `{ resolver, allowed, required? }` | unset | Opt-in Identity Platform tenants. See [[Multi-Tenancy|Multi-Tenancy]]. |
| `sessionCookie` | `{ name, priority?, checkRevoked? }` | unset | Opt-in Firebase session cookie verification. See [[Session Cookies|Session-Cookies]]. |

### Tenants and session cookies

Both options are opt-in. Without them, tokens are verified at project level and only the `Authorization` header is read.

```typescript
auth: {
  config: {
    tenant: {
      resolver: (req) => req.headers['x-tenant-id'],
      allowed: Object.values(Tenant), // a string enum of tenantIds, or (id) => isKnownTenant(id)
      required: true,
    },
    sessionCookie: { name: '__session', priority: 'header-first', checkRevoked: true },
  },
}
```

`allowed` is required whenever `tenant` is set, and it holds Identity Platform tenant ids, not display names. Build it from a string enum with `Object.values(Tenant)` rather than a hand-written `string[]`.

- [[Multi-Tenancy|Multi-Tenancy]] covers the resolver, the `allowed` list, the enum pattern, request outcomes and error codes.
- [[Session Cookies|Session-Cookies]] covers how the cookie is read, how to issue and clear it, and the security notes.
- [[Multi-Tenancy Strategies|Multi-Tenancy-Strategies]] explains when to use tenants and when to use one set of credentials per tenant.
