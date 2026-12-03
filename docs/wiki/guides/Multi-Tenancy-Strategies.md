# Multi-Tenancy Strategies

"Multi-tenancy" means two different things when Firebase Authentication is involved. They solve different problems and can be combined, and this library supports only one of them today.

## The two dimensions

### Dimension 1: one set of credentials per tenant

Each tenant has its own Firebase project, and so its own service account, user pool, quotas and billing. The application serves all of them, so for each request it has to pick the right credentials before it can verify anything.

In NestJS this is usually built with `ContextIdStrategy` and durable providers. A strategy reads the tenant from the request and gives every tenant its own durable subtree of providers, so each tenant keeps its own long-lived instance, such as a Firebase Admin app or a database connection, and reuses it across requests. The [Multi-Tenancy page of nestjs-redisom](https://github.com/Alpha018/nestjs-redisom/wiki/Multi-Tenancy) shows that pattern applied to Redis connections.

### Dimension 2: Identity Platform tenants inside one project

All tenants share one Firebase project and one service account. Identity Platform separates their users into tenants, and a token carries the tenant in its `firebase.tenant` claim. Nothing heavy exists per tenant: the Admin SDK hands out a lightweight tenant-aware Auth object, so no durable providers are needed and the guard stays a singleton.

This is what [[Multi-Tenancy|Multi-Tenancy]] documents and what this library implements.

## Which one do you need

| Question | Identity Platform tenants (dimension 2) | One set of credentials per tenant (dimension 1) |
| :--- | :--- | :--- |
| Do tenants need separate Firebase projects? | No | Yes |
| Separate service accounts, quotas or billing per tenant? | No, they are shared | Yes |
| Users isolated from each other inside one pool? | Yes, by tenant | Yes, by project |
| Same email address allowed in two tenants? | Yes | Yes |
| Per-tenant sign-in providers (SAML, OIDC)? | Yes | Yes |
| Data residency or contractual isolation of credentials? | Not enough on its own | Yes |
| Cost per added tenant | A tenant record | A project to create and maintain |
| Memory and wiring in the app | Light, one provider | Heavy, a durable subtree per tenant |
| Supported by this library | Yes | Not built in |

A practical rule: start with Identity Platform tenants. Move to separate credentials only when a requirement forces it, such as a customer who must own their own Firebase project, or a regulatory need to keep keys apart.

## Combining both: a matrix

The two dimensions are independent, so they can be combined. The combined result is a grid:

- The rows are Firebase projects, with their own credentials (dimension 1).
- The columns are Identity Platform tenants inside each project (dimension 2).

```text
                   tenant: acme      tenant: globex     tenant: initech
project: eu-prod   eu-prod/acme      eu-prod/globex     eu-prod/initech
project: us-prod   us-prod/acme      us-prod/globex     us-prod/initech
```

Every request lands in one cell, and the application has to resolve both coordinates, in order:

1. Resolve the project and load its credentials. This is the dimension 1 work, and it is where durable providers fit.
2. Resolve the tenant inside that project. This is the dimension 2 work, and it is what the `tenant` option does.
3. Verify the token against that project and tenant, and trust the tenant claim of the verified token.

A request that is valid in one cell must never be accepted in another, so both checks apply: the credentials say which project the token must come from, and the tenant says which user pool inside it.

## What this library covers

| Capability | Status |
| :--- | :--- |
| Identity Platform tenants in one project (columns) | Supported through the `tenant` option |
| Session cookies, with or without tenants | Supported through the `sessionCookie` option |
| Several Firebase projects or credentials in one process (rows) | Not built in |

`FirebaseProvider` initializes one Firebase Admin app and reuses it, so the guard verifies tokens against the single project it was configured with. Serving several projects from the same process means managing their Firebase Admin apps, and the per-request choice among them, in your own code, for instance with the durable provider pattern described above. The `tenant` option covers the tenant coordinate for the one project the library is configured with, so a full matrix needs custom work around it.

If you need the matrix and would like it supported in the library, open an issue describing your setup.
