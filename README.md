# NestJS Firebase Auth

<div align="center">
  <a href="https://nestjs.com/" target="_blank">
    <img src="https://docs.nestjs.com/assets/logo_text.svg" width="150" alt="Nest Logo" />
  </a>
</div>

<h3 align="center">NestJS Passport Strategy for Firebase Auth using Firebase Admin SDK, which includes the Firebase SDK library for use.</h3>

<p align="center">
  <b><a href="docs/wiki/Home.md">Check out the Wiki for full documentation and guides!</a></b>
</p>

<div align="center">
  <a href="https://nestjs.com" target="_blank">
    <img src="https://img.shields.io/badge/built%20with-NestJs-red.svg" alt="Built with NestJS">
  </a>
  <a href="https://github.com/Alpha018/nestjs-firebase-auth/actions">
    <img src="https://github.com/Alpha018/nestjs-firebase-auth/actions/workflows/test.yml/badge.svg" alt="Test Status">
  </a>
  <a href="https://github.com/Alpha018/nestjs-firebase-auth">
    <img src="https://img.shields.io/github/stars/Alpha018/nestjs-firebase-auth?style=social" alt="GitHub stars">
  </a>
</div>

## Table of Contents

- [Installation](#installation)
- [Usage](#usage)
  - [Import the Module](#import-the-module)
  - [Parameter Options](#parameter-options)
  - [Auth Guard Without Role Validation](#auth-guard-without-role-validation)
  - [Auth Guard With Role Validation](#auth-guard-with-role-validation)
  - [Claim-Based Authorization (Fine-Grained)](#claim-based-authorization-fine-grained)
  - [Controller-Level Authentication with Method-Level Authorization](#controller-level-authentication-with-method-level-authorization)
  - [Additional Information](#additional-information)
  - [Tenants and Session Cookies](#tenants-and-session-cookies)
- [Migration Guide (v2.0.0)](#migration-guide-v200)
- [Migration Guide (v1.9.x)](#migration-guide-v19x)
- [Documentation](#documentation)
- [Resources](#resources)
- [Stay in touch](#stay-in-touch)
- [License](#license)

> **⚠️ Breaking change in v2.0.0:** the minimum required Node.js version is now **22.12**, and the
> bundled Firebase Admin SDK moved to **v14**. See the [v2.0.0 Migration Guide](#migration-guide-v200)
> before upgrading.

## Installation

```bash
npm i @alpha018/nestjs-firebase-auth firebase-admin
```

## Usage

### Import The Module

To use Firebase authentication in your application, import the module into your main module.

```ts
import { FirebaseAdminModule } from '@alpha018/nestjs-firebase-auth';

@Module({
  imports: [
    ...
      FirebaseAdminModule.forRootAsync({
        imports: [ConfigModule],
        useFactory: (configService: ConfigService) => ({
          // SELECT ONLY ONE: BASE64 OR OPTIONS (Firebase Options)!
          base64: configService.get('FIREBASE_SERVICE_ACCOUNT_BASE64'), // Base64 encoded service account JSON string
          options: {}, // Use this if not using base64
          auth: {
            config: {
              extractor: ExtractJwt.fromAuthHeaderAsBearerToken(), // Choose your extractor from the Passport library
              checkRevoked: true, // Set to true if you want to check for revoked Firebase tokens
              validateRole: true, // Set to true if you want to validate user roles
              useLocalDecode: true, // Set to true to resolve roles and claims locally from the token, without a Firebase call
              rolesClaimKey: 'user_roles' // Set the name of the key within the Firebase custom claims that stores user roles
            },
          },
        }),
        inject: [ConfigService],
      }),
    ...
  ],
})
```

## Parameter Options

| Parameter                   | Type       | Required | Description                                                                                                                                                                                                               |
|-----------------------------|------------|----------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `base64`                    | `string`   | Yes*     | Base64 encoded service account JSON string. Required if `options` is not provided.                                                                                                                                        |
| `options`                   | `object`   | Yes*     | Firebase Admin SDK configuration options. Required if `base64` is not provided.                                                                                                                                           |
| `auth.config.extractor`     | `function` | Optional | A custom extractor function from the Passport library to extract the token from the request.                                                                                                                              |
| `auth.config.checkRevoked`  | `boolean`  | Optional | Set to `true` to check if the Firebase token has been revoked. Defaults to `false`.                                                                                                                                       |
| `auth.config.validateRole`  | `boolean`  | Optional | Set to `true` to validate user roles using Firebase custom claims. Defaults to `false`.                                                                                                                                   |
| `auth.config.useLocalDecode` | `boolean` | Optional | Set to `true` to validate roles and claims using the values already decoded from the JWT token, instead of fetching them from Firebase. Defaults to `false`. **Note:** If you update the claims, previously issued tokens may still contain outdated values and remain valid. |
| `auth.config.useLocalRoles` | `boolean`  | Optional | Set to `true` to validate user roles using local custom claims inside the JWT token. Defaults to `false`. **Note:** If you update the claims, previously issued tokens may still contain outdated roles and remain valid. (deprecated, use `useLocalDecode`) |
| `auth.config.rolesClaimKey` | `string`   | Optional | The name of the key within the Firebase custom claims that stores user roles. Defaults to `'roles'`. This allows you to customize the property name for roles in your custom claims object.                               |
| `auth.config.claimsClaimKey` | `string`  | Optional | The name of the key within the Firebase custom claims that stores fine-grained claims. Defaults to `'permissions'`. **Note:** Firebase caps the combined size of all custom claims at ~1000 bytes once serialized, shared across `rolesClaimKey`, `claimsClaimKey`, and anything else stored there. With many fine-grained claims across several domains, use short claim codes instead of long descriptive strings to stay under that budget. |
| `auth.config.tenant` | `object` | Optional | Enables Identity Platform multi-tenancy: tokens are verified with the tenant-aware Auth of the resolved tenant, in the same Firebase project. See [Tenants and Session Cookies](#tenants-and-session-cookies). |
| `auth.config.tenant.resolver` | `function` | Yes* | Returns the tenant id for the request (sync or async), for example from a header. Required when `tenant` is set. |
| `auth.config.tenant.allowed` | `string[]` or `function` | Yes* | Tenant ids the guard accepts, as a list (build it with `Object.values(YourEnum)`) or a predicate `(id) => boolean`, sync or async. Required when `tenant` is set. |
| `auth.config.tenant.required` | `boolean` | Optional | Rejects with 403 the requests for which the resolver returns no tenant. Defaults to `false`. |
| `auth.config.sessionCookie` | `object` | Optional | Enables Firebase session cookies. When omitted, only the Authorization token is read. |
| `auth.config.sessionCookie.name` | `string` | Yes* | Name of the cookie that carries the session cookie. Required when `sessionCookie` is set. |
| `auth.config.sessionCookie.priority` | `'header-first'` or `'cookie-first'` | Optional | Source used when a request has both. Defaults to `'header-first'`. |
| `auth.config.sessionCookie.checkRevoked` | `boolean` | Optional | Checks whether the session cookie was revoked. Falls back to `auth.config.checkRevoked`, then `false`. |

### Auth Guard Without Role Validation

To protect an endpoint without validating user roles, use the Auth Guard to ensure the Firebase user's token is valid.

```ts
import { Auth, FirebaseProvider } from '@alpha018/nestjs-firebase-auth';

export class AppController {
  constructor(
    private readonly firebaseProvider: FirebaseProvider,
  ) {}

  @Auth() // This line protects your endpoint with Firebase Auth
  @Get()
  mainFunction() {
    return 'Hello World';
  }
}
```

### Auth Guard With Role Validation

To enforce role-based access control, you need to set role-based custom claims in Firebase. Here's how you can set roles for a user using `setClaimsRoleBase`:

```ts
import { FirebaseProvider } from '@alpha018/nestjs-firebase-auth';

enum Roles {
  ADMIN,
  USER,
}

@Controller('')
export class AppController {
  constructor(
    private readonly firebaseProvider: FirebaseProvider,
  ) {}

  @Get()
  async setUserRoles() {
    await this.firebaseProvider.setClaimsRoleBase<Roles>(
      'some-firebase-uid', // The UID of the user you want to set roles for
      [Roles.ADMIN]
    );
    return { status: 'ok' }
  }
}
```

Then, use the Auth Guard with role validation to check if a user has the necessary permissions to access an endpoint:

```ts
import { Roles } from '@alpha018/nestjs-firebase-auth';
enum Roles {
  ADMIN,
  USER,
}

@Controller('')
export class AppController {
  constructor(
    private readonly firebaseProvider: FirebaseProvider,
  ) {}

  @Roles(Roles.ADMIN, Roles.USER) // This line checks the custom claims of the Firebase user AND ensures the user is authenticated (implicitly applies FirebaseGuard)
  @Get()
  mainFunction() {
    return 'Hello World';
  }
}
```

### Claim-Based Authorization (Fine-Grained)

`@RequireClaims` checks access finer than roles: the user must hold **every** listed claim, not
just one. It reads a separate custom-claims key (`permissions` by default, configurable via
`claimsClaimKey`).

```ts
import { FirebaseProvider } from '@alpha018/nestjs-firebase-auth';

enum UsersClaim {
  READ = 'users:read',
  WRITE = 'users:write',
}

@Controller('')
export class AppController {
  constructor(
    private readonly firebaseProvider: FirebaseProvider,
  ) {}

  @Get()
  async setUserClaims() {
    await this.firebaseProvider.setClaimsPermissionBase<UsersClaim>(
      'some-firebase-uid', // The UID of the user you want to set claims for
      [UsersClaim.READ, UsersClaim.WRITE],
    );
    return { status: 'ok' }
  }
}
```

Then, use `@RequireClaims` to check that a user holds every required claim to access an endpoint:

```ts
import { RequireClaims } from '@alpha018/nestjs-firebase-auth';

enum UsersClaim {
  READ = 'users:read',
  WRITE = 'users:write',
}

@Controller('')
export class AppController {
  @RequireClaims(UsersClaim.READ, UsersClaim.WRITE) // Requires BOTH claims AND ensures the user is authenticated (implicitly applies FirebaseGuard)
  @Get()
  mainFunction() {
    return 'Hello World';
  }
}
```

`@RequireClaims` is generic, so claims from different domains (`UsersClaim`, `InvoicesClaim`,
`ReportsClaim`, ...) can coexist as plain strings in the same custom-claims array. It also combines
with roles and policies on a single route through `@Auth({ roles, claims, policies })`.

### Controller-Level Authentication with Method-Level Authorization

You can apply authentication at the controller level using `@Auth()` and then define specific roles for individual routes using `@Roles()`. The library is optimized to prevent redundant token verification in this scenario.

```ts
import { Auth, Roles } from '@alpha018/nestjs-firebase-auth';

enum AppRoles {
  ADMIN,
  USER,
}

@Auth() // Protects all routes in this controller (ensures valid token)
@Controller('users')
export class UsersController {
  
  @Get('profile')
  getProfile() {
    // Accessible by any authenticated user
    return { status: 'ok' };
  }

  @Roles(AppRoles.ADMIN) // Adds specific authorization requirement
  @Get('admin-dashboard')
  getAdminDashboard() {
    // Accessible ONLY by authenticated users with ADMIN role
    return { status: 'secure' };
  }
}
```

### Additional Information

To retrieve the Decoded ID Token and role claims within a protected route, use the `@FirebaseUser` and `@FirebaseRolesClaims` parameter decorators.

```ts
import {
  FirebaseProvider,
  FirebaseUser,
  FirebaseRolesClaims,
  Roles,
} from '@alpha018/nestjs-firebase-auth';

import { DecodedIdToken } from 'firebase-admin/auth';

enum Roles {
  ADMIN,
  USER,
}

@Controller('')
export class AppController {
  constructor(
    private readonly firebaseProvider: FirebaseProvider,
  ) {}

  @Roles(Roles.ADMIN, Roles.USER)
  @Get()
  async mainFunction(
    @FirebaseUser() user: DecodedIdToken,
    @FirebaseRolesClaims() claims: Roles[],
  ) {
    return {
      user,
      claims
    };
  }
}
```

#### Difference Between `@FirebaseUser` and `@FirebaseRolesClaims`

> **Note:** Starting from version `>=1.7.x`, these two decorators are explicitly separated to avoid confusion (see [issue #11](https://github.com/Alpha018/nestjs-firebase-auth/issues/11)):

- `@FirebaseUser()` → Returns the **full decoded token** (`DecodedIdToken`).
- `@FirebaseRolesClaims()` → Returns only the **custom role claims** (roles/permissions) defined for the user.

This separation ensures that developers can access both the raw Firebase user object and the role/claims information independently.

### Tenants and Session Cookies

Both features are opt-in through `auth.config`. Without them the guard behaves as before.

#### Multi-Tenancy (Identity Platform)

Set `tenant` to verify the users of Identity Platform tenants that live inside your Firebase project. A string enum of tenant ids gives each tenant a readable name and doubles as the `allowed` list:

```ts
export enum Tenant {
  Acme = 'acme-a1b2c', // the tenantId from Identity Platform, not the display name
  Globex = 'globex-d3e4f',
}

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
});
```

- The guard verifies the token with the tenant-aware Auth of the resolved tenant, and the tenant claim of the verified token decides role and claims lookups.
- A resolved id that is not in `allowed`, or a missing one when `required` is `true`, gets a 403. A token issued for another tenant gets a 401.
- `allowed` is required because the Admin SDK keeps one instance per tenant id, and the id comes from the request.
- Use `@FirebaseTenant()` in a protected route to read the tenant of the authenticated user:

```ts
@Get('whoami')
@Auth()
whoami(@FirebaseUser() user: DecodedIdToken, @FirebaseTenant() tenant?: Tenant) {
  return { uid: user.uid, tenant };
}
```

#### Session Cookies

Set `sessionCookie` to authenticate with a Firebase session cookie, alone or next to the `Authorization` header:

```ts
auth: {
  config: {
    sessionCookie: { name: '__session', priority: 'header-first', checkRevoked: true },
  },
}
```

- A header token is verified with `verifyIdToken` and a cookie with `verifySessionCookie`. The guard reads the cookie from `request.cookies` or the raw `Cookie` header, so it works on Express and Fastify, with or without a cookie plugin.
- If the chosen credential is invalid, the request fails. The guard does not fall back to the other one.
- The library ships no login or logout routes. Create the cookie in your own route with `createSessionCookie`, and set `HttpOnly`, `Secure` and a `SameSite` value on it. Cookie auth is exposed to CSRF, so add CSRF protection on routes that change state.

```ts
const cookie = await this.firebaseProvider.createSessionCookie(idToken, 14 * 24 * 60 * 60 * 1000);
res.cookie('__session', cookie, { httpOnly: true, secure: true, sameSite: 'lax' });
```

#### FirebaseProvider Additions

| Method | Description |
| :--- | :--- |
| `authFor(tenantId?)` | Returns the project-level Auth, or the tenant-aware Auth when a tenant id is given. |
| `createSessionCookie(idToken, expiresInMs, tenantId?)` | Creates a session cookie from an ID token. The lifetime goes from 5 minutes to 14 days. |
| `verifySessionCookie(cookie, checkRevoked, tenantId?)` | Verifies a session cookie. |
| `getClaimsRoleBase`, `getClaimsPermissionBase`, `setClaimsBase`, `setClaimsRoleBase`, `setClaimsPermissionBase` | Each accepts an optional tenant id as the last argument. |

#### New Error Codes

| Code | Status | When |
| :--- | :--- | :--- |
| `FIREBASE_AUTH_TENANT_NOT_ALLOWED` | 403 | The tenant is missing and required, or it is not in `allowed`. |
| `FIREBASE_AUTH_TENANT_MISMATCH` | 401 | The token belongs to a different tenant than the resolved one. |

Expired and revoked session cookies use the existing `FIREBASE_AUTH_TOKEN_EXPIRED` and `FIREBASE_AUTH_TOKEN_REVOKED` codes.

The wiki has the full guides: [Multi-Tenancy](docs/wiki/usage/Multi-Tenancy.md), [Session Cookies](docs/wiki/usage/Session-Cookies.md) and [Multi-Tenancy Strategies](docs/wiki/guides/Multi-Tenancy-Strategies.md), which explains when to use tenants and when you need one set of credentials per tenant.

## Migration Guide (v2.0.0)

`v2.0.0` upgrades the bundled Firebase Admin SDK from v13 to **v14**. This library's own API is
unchanged; the breaking changes come from the SDK:

| Change | Action required |
|---|---|
| Minimum Node.js is now `22.12` | Upgrade your runtime — Node.js 20 is end-of-life |
| `auth` namespace removed from the `firebase-admin` root | Import `DecodedIdToken` from `firebase-admin/auth` |

**➡️ Full details, including Jest configuration, are in the [Migrations guide](docs/wiki/guides/Migrations.md).**

## Migration Guide (v1.9.x)

To improve semantic clarity and developer experience, direct usage of guards was deprecated in favor of more descriptive decorators. As of `v3.0.0`, `RolesGuard` and the public `FirebaseGuard` export have been removed entirely — see the [Migrations guide](docs/wiki/guides/Migrations.md#removal-of-deprecated-guards-and-decorators).

### 1. Replace `RolesGuard` with `@Roles`

**Removed in v3.0.0:**

```ts
@UseGuards(FirebaseGuard) // or alone if global
@RolesGuard(Roles.ADMIN)
```

**New Way:**

```ts
@Roles(Roles.ADMIN)
```

*Note: `@Roles` automatically applies the authentication guard.*

---

### 2. Replace `UseGuards(FirebaseGuard)` with `@Auth`

**Removed in v3.0.0:**

```ts
@UseGuards(FirebaseGuard)
```

**New Way:**

```ts
@Auth()
```

---

### Why migrate?

- **Better readability**: `@Auth` vs `@UseGuards(FirebaseGuard)` clearly states intent.
- **Optimized Performance**: The new decorators use an optimized guard that prevents redundant token verification checks when composing controllers and methods.

## Documentation

For more detailed information, guides, and advanced examples, please visit our [Project Wiki](docs/wiki/Home.md).

## Resources

Check out a few resources that may come in handy when working with NestJS:

- Visit the [NestJS Documentation](https://docs.nestjs.com) to learn more about the framework.
- Visualize your application graph and interact with the NestJS application in real-time using [NestJS Devtools](https://devtools.nestjs.com).

## Stay in touch

- Author - [Tomás Alegre](https://github.com/Alpha018)

## License

Nest is [MIT licensed](https://github.com/nestjs/nest/blob/master/LICENSE).
