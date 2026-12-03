import { ExecutionContext, CanActivate, Injectable, Inject } from '@nestjs/common';
import { JwtFromRequestFunction, ExtractJwt } from 'passport-jwt';
import { DecodedIdToken } from 'firebase-admin/auth';
import { Reflector } from '@nestjs/core';

import {
  FIREBASE_CLAIMS_USER_METADATA,
  FIREBASE_APP_ROLES_DECORATOR,
  FIREBASE_TOKEN_USER_METADATA,
  FIREBASE_TENANT_METADATA,
  FIREBASE_ADMIN_CONFIG,
} from '../constant/firebase.constant';
import {
  InsufficientRoleException,
  TokenNotFoundException,
} from '../error/firebase-auth.exception';
import { FirebaseConstructorInterface } from '../interface/firebase-constructor.interface';
import { TokenSourceResolver, TokenSource } from '../token/token-source.resolver';
import { mapFirebaseAuthError } from '../error/firebase-auth.handler';
import { FirebaseProvider } from '../provider/firebase.provider';
import { TenantResolver } from '../tenant/tenant.resolver';

@Injectable()
/**
 * Class FirebaseGuard
 * @description A NestJS Guard that validates Firebase Authentication tokens and checks role-based access.
 *
 * Internal implementation detail, no longer part of the public API — use `@Auth` or `@Roles`
 * instead of applying it directly with `@UseGuards`.
 */
export class FirebaseGuard implements CanActivate {
  /** Token extractor resolved once at construction to avoid rebuilding it per request. */
  private readonly extractor: JwtFromRequestFunction;
  private readonly tokenSources: TokenSourceResolver;
  private readonly tenants: TenantResolver;

  /**
   * Creates an instance of FirebaseGuard.
   * @param firebaseProvider Service to handle Firebase Authentication and token verification.
   * @param config Firebase Admin SDK configuration.
   * @param reflector Utility to retrieve metadata (roles) from route handlers.
   */
  constructor(
    private readonly firebaseProvider: FirebaseProvider,
    @Inject(FIREBASE_ADMIN_CONFIG)
    private readonly config: FirebaseConstructorInterface,
    private readonly reflector: Reflector,
  ) {
    const authConfig = this.config?.auth?.config;
    this.extractor = authConfig?.extractor ?? ExtractJwt.fromAuthHeaderAsBearerToken();
    this.tokenSources = new TokenSourceResolver(
      (request) => this.extractTokenFromRequest(request),
      authConfig?.sessionCookie,
    );
    this.tenants = new TenantResolver(authConfig?.tenant);
  }

  /**
   * Validates incoming requests based on Firebase Authentication and optional role requirements.
   * @param context Execution context of the current request.
   * @returns A promise that resolves to `true` if the request is authorized.
   * @throws {FirebaseAuthException} If the token is missing/invalid/expired/revoked (401),
   * or the user lacks a required role (403).
   */
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const authConfig = this.config?.auth?.config;

    const source = this.tokenSources.resolve(request);

    if (!source) {
      throw new TokenNotFoundException();
    }

    // Optimization: Check if the user is already attached to request to avoid redundant verification
    // This handles cases where the guard is applied multiple times (e.g. global + composed decorator)
    if (request.metadata?.[FIREBASE_TOKEN_USER_METADATA]) {
      const decodedToken = request.metadata[FIREBASE_TOKEN_USER_METADATA].user;
      return this.handleRoleValidation(
        context,
        request,
        decodedToken,
        authConfig?.useLocalDecode ?? authConfig?.useLocalRoles ?? false,
        authConfig?.validateRole ?? false,
      );
    }

    const tenantId = await this.tenants.resolve(request);

    const decodedToken = await this.verifyToken(source, tenantId);

    await this.tenants.assertToken(decodedToken, tenantId);

    this.attachUserToRequest(request, decodedToken);
    this.attachTenantToRequest(request, decodedToken);

    if (!authConfig?.validateRole) {
      return true;
    }

    return this.handleRoleValidation(
      context,
      request,
      decodedToken,
      authConfig?.useLocalDecode ?? authConfig?.useLocalRoles ?? false,
      authConfig?.validateRole ?? false,
    );
  }

  /**
   * Handles role-based validation for the request. Fetches and attaches the user's roles
   * whenever role validation is enabled (even if this specific route has no `@Roles()`
   * requirement), so `PoliciesGuard` can read them from `request.metadata`. It then checks
   * the roles required by the route handler, if any.
   *
   * @param context The execution context, used to access route metadata.
   * @param request The incoming HTTP request object.
   * @param decodedToken The user's decoded Firebase ID token.
   * @param useLocalRoles A flag indicating whether to use roles from the token payload or fetch from Firebase.
   * @param validateRole Whether role validation is enabled globally (`auth.config.validateRole`).
   * @returns A promise that resolves to `true` if the user is authorized, otherwise `false`.
   */
  private async handleRoleValidation(
    context: ExecutionContext,
    request: any,
    decodedToken: DecodedIdToken,
    useLocalRoles: boolean,
    validateRole: boolean,
  ): Promise<boolean> {
    const requiredRoles = this.reflector.getAllAndOverride(FIREBASE_APP_ROLES_DECORATOR, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!validateRole && !requiredRoles?.length) {
      return true;
    }

    const userRoles = await this.firebaseProvider.getClaimsRoleBase(
      decodedToken,
      useLocalRoles,
      ...this.tenants.claimsLookup(decodedToken),
    );
    this.attachClaimsToRequest(request, userRoles);

    if (!requiredRoles?.length) {
      return true;
    }

    const requiredRolesSet = new Set(requiredRoles);
    const hasRequiredRole = userRoles?.some((role) => requiredRolesSet.has(role)) ?? false;

    if (!hasRequiredRole) {
      throw new InsufficientRoleException();
    }

    return true;
  }

  /**
   * Verifies the token with the verifier that matches its source: `verifySessionCookie` for a
   * session cookie and `verifyIdToken` for an Authorization token. Without a tenant, the
   * project-level Auth is used.
   * @param source The token and the place it was read from.
   * @param tenantId The tenant resolved for the request, if any.
   * @returns The decoded token.
   * @throws {FirebaseAuthException} If the token is invalid, expired, revoked, or belongs to another tenant.
   */
  private async verifyToken(
    { token, kind }: TokenSource,
    tenantId?: string,
  ): Promise<DecodedIdToken> {
    const authConfig = this.config?.auth?.config;
    try {
      if (kind === 'cookie') {
        const checkRevoked =
          authConfig?.sessionCookie?.checkRevoked ?? authConfig?.checkRevoked ?? false;
        return await this.firebaseProvider.verifySessionCookie(token, checkRevoked, tenantId);
      }

      const auth = tenantId ? this.firebaseProvider.authFor(tenantId) : this.firebaseProvider.auth;
      return await auth.verifyIdToken(token, authConfig?.checkRevoked ?? false);
    } catch (error) {
      throw mapFirebaseAuthError(error);
    }
  }

  /**
   * Attaches the tenant of the verified token to the request metadata when tenancy is enabled.
   * @param request The request object.
   * @param decodedToken The decoded Firebase token.
   */
  private attachTenantToRequest(request: any, decodedToken: DecodedIdToken): void {
    const value = this.tenants.metadataFor(decodedToken);
    if (value) {
      request.metadata = { ...request.metadata, [FIREBASE_TENANT_METADATA]: value };
    }
  }

  /**
   * Attaches the decoded user token to the request metadata.
   * @param request The request object.
   * @param user The decoded Firebase ID token.
   */
  private attachUserToRequest(request: any, user: DecodedIdToken): void {
    request.metadata = { ...request.metadata, [FIREBASE_TOKEN_USER_METADATA]: { user } };
  }

  /**
   * Attaches the user's claims to the request metadata.
   * @param request The request object.
   * @param claims The user's custom claims.
   */
  private attachClaimsToRequest(request: any, claims: unknown): void {
    request.metadata = { ...request.metadata, [FIREBASE_CLAIMS_USER_METADATA]: { claims } };
  }

  /**
   * Extracts a JWT token from the Authorization header.
   * @param request The HTTP request object.
   * @returns The extracted token or `null` if not present.
   */
  private extractTokenFromRequest(request: any): string | null {
    return this.extractor(request);
  }
}
