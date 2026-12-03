# Multi-Tenancy Strategies

"Multi-tenancy" means two different things when Firebase Authentication is involved. They solve different problems and can be combined. Each strategy below starts with what it is for and when the other one fits better.

| | Strategy A: Identity Platform tenants | Strategy B: one set of credentials per tenant |
| :--- | :--- | :--- |
| Firebase projects | One, shared | One per tenant |
| Service account | One, shared | One per tenant |
| What separates tenants | The `tenantId` of Identity Platform | The Firebase project itself |
| Nest providers | Regular singletons | Durable providers, one subtree per tenant |
| Built into this library | Yes (`tenant` option) | No, you build it with the pattern below |

## Choosing a strategy

| Question | Choose A | Choose B |
| :--- | :--- | :--- |
| Do all tenants fit in one Firebase project? | Yes | No |
| Does a tenant need its own project, service account, quotas or billing? | No | Yes |
| Must a customer own and control their Firebase project? | No | Yes |
| Contractual or regulatory need to keep keys and projects apart? | No | Yes |
| Cost of adding a tenant | A tenant record | A project to create and maintain |
| Memory and wiring in the app | Light | One durable subtree per tenant |

Start with A. Move to B only when a requirement forces it. If you need both, see [Combining both](#combining-both-a-matrix).

## Strategy A: Identity Platform tenants

### What it is for

Use it when every tenant can share one Firebase project and one service account, and you only need their users kept apart. Identity Platform splits the user pool into tenants. A user created in one tenant does not exist in another, even with the same email address, and every token carries its tenant in the `firebase.tenant` claim.

Nothing heavy exists per tenant. The Admin SDK hands out a lightweight tenant-aware Auth object, so no durable providers are needed and the guard stays a singleton.

### When not to use it

Choose [Strategy B](#strategy-b-one-set-of-credentials-per-tenant) instead when a tenant must have its own Firebase project, its own service account or separate quotas and billing, or when the customer has to own the project. Tenants of one project share all of those, so Strategy A cannot satisfy such a requirement.

### How to apply it

This is what the library implements. Enable it with the `tenant` option:

```typescript
export enum Tenant {
  Acme = 'acme-a1b2c',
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

The guard verifies each token with the tenant-aware Auth of the resolved tenant, compares the tenant claim of the verified token with it, and uses that claim for roles and claims lookups. Decorators such as `@Auth()`, `@Roles()`, `@RequireClaims()`, `@Policies()`, `@FirebaseUser()` and `@FirebaseTenant()` work as usual. The resolver, the `allowed` list, error codes and troubleshooting are on the [[Multi-Tenancy|Multi-Tenancy]] page, and sessions in cookies are covered in [[Session Cookies|Session-Cookies]].

## Strategy B: one set of credentials per tenant

### What it is for

Use it when each tenant has its own Firebase project, and therefore its own service account, user pool, quotas and billing. The application serves all of them, so for every request it must pick the right credentials before it can verify anything.

In NestJS this is built with `ContextIdStrategy` and durable providers. A strategy reads the tenant from the request and gives each tenant its own durable subtree of providers. Each tenant keeps one long-lived instance, here a Firebase Admin app, and reuses it across requests instead of creating one per request. The [Multi-Tenancy page of nestjs-redisom](https://github.com/Alpha018/nestjs-redisom/wiki/Multi-Tenancy) applies the same pattern to Redis connections.

### When not to use it

Choose [Strategy A](#strategy-a-identity-platform-tenants) instead when one Firebase project is enough for every tenant. Strategy B costs more: a project and a service account per tenant, a Firebase Admin app held in memory for each one, and a global strategy registered in your application. If the only goal is to keep users apart, Identity Platform tenants do that without any of this.

### What the library covers

The library does not implement Strategy B. `FirebaseProvider` initializes one Firebase Admin app and reuses it, and `@Auth()` verifies against that single project. For several projects you write the pieces below yourself on top of `firebase-admin`; they work with the library's `@FirebaseUser()` decorator.

### How to apply it

The example resolves the tenant from the `x-tenant-id` header and keeps one named Firebase Admin app per tenant.

#### 1. A registry of tenant credentials

Load the real credentials from your configuration or a secrets manager. The map doubles as the allow-list, so a tenant that is not in it never gets an app.

```typescript
// tenant-credentials.ts
import { AppOptions, cert } from 'firebase-admin/app';

export const TENANT_APPS: Record<string, () => AppOptions> = {
  acme: () => ({ credential: cert(JSON.parse(process.env.FIREBASE_ACME_SERVICE_ACCOUNT!)) }),
  globex: () => ({ credential: cert(JSON.parse(process.env.FIREBASE_GLOBEX_SERVICE_ACCOUNT!)) }),
};
```

#### 2. The context strategy

It creates one durable context per known tenant and passes the tenant id as the payload. An unknown tenant gets no durable context.

```typescript
// tenant-context.strategy.ts
import {
  ContextIdFactory,
  ContextIdStrategy,
  ContextId,
  HostComponentInfo,
} from '@nestjs/core';
import { TENANT_APPS } from './tenant-credentials';

export class TenantContextStrategy implements ContextIdStrategy {
  private readonly subTrees = new Map<string, ContextId>();

  attach(contextId: ContextId, request: any) {
    const raw = String(request.headers['x-tenant-id'] ?? '').toLowerCase();
    const tenantId = raw in TENANT_APPS ? raw : undefined;

    if (!tenantId) {
      return { resolve: () => contextId, payload: { tenantId } };
    }

    let subTree = this.subTrees.get(tenantId);
    if (!subTree) {
      subTree = ContextIdFactory.create();
      this.subTrees.set(tenantId, subTree);
    }

    return {
      resolve: (info: HostComponentInfo) => (info.isTreeDurable ? subTree : contextId),
      payload: { tenantId },
    };
  }
}
```

Register it once, before the application is created, for example in `main.ts`:

```typescript
ContextIdFactory.apply(new TenantContextStrategy());
```

#### 3. The durable service

One instance is built per tenant and reused for every request of that tenant. It owns the tenant's Firebase Admin app.

```typescript
// tenant-firebase.service.ts
import { ForbiddenException, Inject, Injectable, Scope } from '@nestjs/common';
import { getApp, getApps, initializeApp, App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { REQUEST } from '@nestjs/core';
import { TENANT_APPS } from './tenant-credentials';

@Injectable({ scope: Scope.REQUEST, durable: true })
export class TenantFirebaseService {
  readonly app: App;

  constructor(@Inject(REQUEST) payload: { tenantId?: string }) {
    const { tenantId } = payload;
    if (!tenantId) {
      throw new ForbiddenException('Unknown tenant');
    }

    this.app = getApps().some((app) => app.name === tenantId)
      ? getApp(tenantId)
      : initializeApp(TENANT_APPS[tenantId](), tenantId);
  }

  get auth() {
    return getAuth(this.app);
  }
}
```

Add `TenantFirebaseService` and the guard below to the `providers` of the module that uses them.

#### 4. A guard of your own

The library's `@Auth()` cannot be used here, because it verifies against its single configured project. Write a guard that verifies with the tenant's own Auth and stores the result under the same metadata key the library uses, so `@FirebaseUser()` keeps working.

```typescript
// tenant-auth.guard.ts
import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { FIREBASE_TOKEN_USER_METADATA } from '@alpha018/nestjs-firebase-auth';
import { TenantFirebaseService } from './tenant-firebase.service';

@Injectable()
export class TenantAuthGuard implements CanActivate {
  constructor(private readonly firebase: TenantFirebaseService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const token = /^Bearer (.+)$/.exec(request.headers.authorization ?? '')?.[1];
    if (!token) {
      throw new UnauthorizedException();
    }

    const user = await this.firebase.auth.verifyIdToken(token).catch(() => {
      throw new UnauthorizedException();
    });
    request.metadata = { ...request.metadata, [FIREBASE_TOKEN_USER_METADATA]: { user } };
    return true;
  }
}
```

Use it on a route and read the user as usual:

```typescript
@Get('me')
@UseGuards(TenantAuthGuard)
me(@FirebaseUser() user: DecodedIdToken) {
  return { uid: user.uid };
}
```

Roles, claims and policies are not available this way, because the library's own guard applies them. If you need them, implement them in your guard or in extra guards that read the user from the same metadata key.

### Things to watch

| Topic | Guidance |
| :--- | :--- |
| Unknown tenants | Reject them before creating anything, as the registry above does. Never create an app for an id that came from a header. |
| Memory | Each tenant holds a Firebase Admin app for the life of the process, and the map of contexts is process-local and never shrinks. |
| Several instances | Every instance of the application builds its own apps and contexts. Nothing is shared between them. |
| Cleanup | Call `deleteApp` from `firebase-admin/app` on shutdown or when a tenant is removed. |
| Global strategy | `ContextIdFactory.apply` is global to the application, so it affects every request-scoped or durable provider in it. |
| Scope | A guard or controller that injects the durable service becomes request-scoped. |

## Combining both: a matrix

The two strategies are independent, so a system can use both. The combined result is a grid:

- The rows are Firebase projects, each with its own credentials (Strategy B).
- The columns are Identity Platform tenants inside each project (Strategy A).

```text
                   tenant: acme      tenant: globex     tenant: initech
project: eu-prod   eu-prod/acme      eu-prod/globex     eu-prod/initech
project: us-prod   us-prod/acme      us-prod/globex     us-prod/initech
```

Every request lands in one cell, and the application resolves both coordinates in order:

1. Resolve the project and load its credentials. This is the Strategy B work, done by the context strategy and the durable service above.
2. Resolve the tenant inside that project. This is the Strategy A work.
3. Verify the token against that project and tenant, and trust the tenant claim of the verified token.

A request valid in one cell must never be accepted in another: the credentials fix the project the token must come from, and the tenant fixes the user pool inside it.

With the pieces of Strategy B, the second step is a call on the tenant's own Auth, inside your guard:

```typescript
const auth = this.firebase.auth.tenantManager().authForTenant(identityPlatformTenantId);
const user = await auth.verifyIdToken(token);
```

Validate the Identity Platform tenant id against an allow-list for that project before the call, for the same reason `allowed` is required in Strategy A: the Admin SDK keeps one instance per id it receives.

The library's `tenant` option covers the second coordinate only for the one project it is configured with. A full matrix needs the guard above, with the tenant handling written in it.

## What this library covers

| Capability | Status |
| :--- | :--- |
| Identity Platform tenants in one project (Strategy A) | Supported through the `tenant` option |
| Session cookies, with or without tenants | Supported through the `sessionCookie` option |
| Several Firebase projects or credentials in one process (Strategy B) | Not built in, use the pattern above |
| The matrix of both | Not built in, use the pattern above |

If you need Strategy B or the matrix supported by the library, open an issue describing your setup.
