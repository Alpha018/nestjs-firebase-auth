import { initializeApp, AppOptions, getApps, getApp, cert, App } from 'firebase-admin/app';
import { TenantAwareAuth, DecodedIdToken, getAuth, Auth } from 'firebase-admin/auth';
import { Injectable } from '@nestjs/common';

import {
  FIREBASE_APP_CLAIMS_DEFAULT_DECORATOR,
  FIREBASE_APP_ROLES_DEFAULT_DECORATOR,
} from '../constant/firebase.constant';
import { FirebaseConstructorInterface } from '../interface/firebase-constructor.interface';

@Injectable()
/**
 *
 * Wrapper around the Firebase Admin SDK providing authentication helpers.
 * @description Manages core functionalities related to Firebase integration.
 *
 * @hiddenNote Written with heart, for someone who inspires in silence (Build Ref: Heart.QuietDedication.YLP).
 */
export class FirebaseProvider {
  /**
   * Returns the Firebase Authentication instance.
   * @returns The Firebase Auth instance associated with the app.
   */
  get auth() {
    return getAuth(this._app);
  }

  /**
   * Returns the Firebase App instance.
   * @returns The initialized Firebase App instance.
   */
  get app() {
    return this._app;
  }

  private readonly _app: App;

  private get claimsKey(): string {
    return this.data.auth?.config?.claimsClaimKey ?? FIREBASE_APP_CLAIMS_DEFAULT_DECORATOR;
  }

  private get rolesKey(): string {
    return this.data.auth?.config?.rolesClaimKey ?? FIREBASE_APP_ROLES_DEFAULT_DECORATOR;
  }

  /**
   * Creates an instance of FirebaseProvider.
   * Initializes Firebase using base64 credentials or an options object.
   * @param data Configuration object containing Firebase credentials (base64-encoded) or options.
   */
  constructor(private readonly data: FirebaseConstructorInterface) {
    if (getApps().length) {
      this._app = getApp();
      return;
    }

    let appOptions: AppOptions | undefined;

    if (data.base64) {
      appOptions = {
        credential: cert(JSON.parse(Buffer.from(data.base64, 'base64').toString('utf-8'))),
      };
    } else if (data.options) {
      appOptions = data.options;
    }

    this._app = initializeApp(appOptions);
  }

  /**
   * Retrieves fine-grained claims from a Firebase user, from the decoded token if
   * `localDecode` is true, or from Firebase custom claims otherwise. Pass `tenantId` to read
   * the custom claims from the tenant-aware Auth.
   *
   * @template T The type of the fine-grained claims stored in the custom claims.
   * @param user The decoded Firebase ID token of the authenticated user.
   * @param localDecode Whether to use the claims from the decoded token instead of fetching them from Firebase.
   * @param tenantId The tenant of the user, when tenancy is enabled.
   * @returns An array of claims type `T` or `undefined` if no claims are found.
   */
  async getClaimsPermissionBase<T>(
    user: DecodedIdToken,
    localDecode: boolean,
    tenantId?: string,
  ): Promise<undefined | T[]> {
    if (localDecode) {
      return user?.[this.claimsKey];
    }

    if (!user) {
      return undefined;
    }

    const { customClaims } = await this.authFor(tenantId).getUser(user.uid);
    return customClaims?.[this.claimsKey];
  }

  /**
   * Sets custom claims for a specific Firebase user, preserving the existing role and
   * fine-grained claims. This method merges the new claims with any existing custom claims,
   * but ensures that the role-specific (e.g., 'roles') and claims-specific (e.g., 'permissions')
   * keys are not overwritten by this operation.
   *
   * @param uid The UID of the user to update.
   * @param claims An object containing the custom claims to set.
   * @param tenantId The tenant of the user, when tenancy is enabled.
   * @returns A promise that resolves once the claims are successfully updated.
   */
  async setClaimsBase(uid: string, claims: Record<string, any>, tenantId?: string): Promise<void> {
    const auth = this.authFor(tenantId);
    const { customClaims } = await auth.getUser(uid);
    return auth.setCustomUserClaims(uid, {
      ...claims,
      [this.claimsKey]: customClaims?.[this.claimsKey],
      [this.rolesKey]: customClaims?.[this.rolesKey],
    });
  }

  /**
   * Retrieves role-based claims from a Firebase user.
   * If `localDecode` is true, roles are retrieved from the decoded token.
   * Otherwise, it fetches roles from Firebase custom claims.
   *
   * @template T The type of roles stored in the claims.
   * @param user The decoded Firebase ID token of the authenticated user.
   * @param localDecode Whether to use locally decoded roles from the token instead of fetching from Firebase.
   * @param tenantId The tenant of the user, when tenancy is enabled.
   * @returns An array of roles type `T` or `undefined` if no roles are found.
   */
  async getClaimsRoleBase<T>(
    user: DecodedIdToken,
    localDecode: boolean,
    tenantId?: string,
  ): Promise<undefined | T[]> {
    if (localDecode) {
      return user?.[this.rolesKey];
    }

    if (!user) {
      return undefined;
    }

    const { customClaims } = await this.authFor(tenantId).getUser(user.uid);
    return customClaims?.[this.rolesKey];
  }

  /**
   * Sets or overwrites the fine-grained claims for a specific Firebase user, replacing the
   * claims-specific key while preserving every other custom claim (e.g. roles). Pass `tenantId`
   * to write through the tenant-aware Auth.
   *
   * @template T The type of the elements in the claims array.
   * @param uid The UID of the user to update.
   * @param claims An array of fine-grained claims to assign to the user. This will replace any existing claims.
   * @param tenantId The tenant of the user, when tenancy is enabled.
   * @returns A promise that resolves once the claims are successfully updated.
   */
  async setClaimsPermissionBase<T>(uid: string, claims: T[], tenantId?: string): Promise<void> {
    const auth = this.authFor(tenantId);
    const { customClaims } = await auth.getUser(uid);
    return auth.setCustomUserClaims(uid, {
      ...(customClaims || {}),
      [this.claimsKey]: claims,
    });
  }

  /**
   * Sets or overwrites the role-based claims for a specific Firebase user, preserving other custom claims.
   * This method merges the new role claims with any existing custom claims by overwriting the value
   * of the role-specific key (e.g., 'roles') while keeping all other claims intact.
   *
   * @template T The type of the elements in the roles array.
   * @param uid The UID of the user to update.
   * @param claims An array of roles to assign to the user. This will replace any existing roles.
   * @param tenantId The tenant of the user, when tenancy is enabled.
   * @returns A promise that resolves once the claims are successfully updated.
   */
  async setClaimsRoleBase<T>(uid: string, claims: T[], tenantId?: string): Promise<void> {
    const auth = this.authFor(tenantId);
    const { customClaims } = await auth.getUser(uid);
    return auth.setCustomUserClaims(uid, {
      ...(customClaims || {}),
      [this.rolesKey]: claims,
    });
  }

  /**
   * Verifies a Firebase session cookie, against a tenant when one is given.
   * @param sessionCookie The session cookie to verify.
   * @param checkRevoked Whether to check if the session cookie has been revoked.
   * @param tenantId The tenant the session cookie belongs to.
   * @returns The decoded token.
   */
  verifySessionCookie(
    sessionCookie: string,
    checkRevoked: boolean,
    tenantId?: string,
  ): Promise<DecodedIdToken> {
    return this.authFor(tenantId).verifySessionCookie(sessionCookie, checkRevoked);
  }

  /**
   * Creates a session cookie from an ID token, for a tenant when one is given.
   * @param idToken The ID token to exchange.
   * @param expiresInMs Lifetime of the session cookie in milliseconds.
   * @param tenantId The tenant the ID token belongs to.
   * @returns The session cookie.
   */
  createSessionCookie(idToken: string, expiresInMs: number, tenantId?: string): Promise<string> {
    return this.authFor(tenantId).createSessionCookie(idToken, { expiresIn: expiresInMs });
  }

  /**
   * Returns the project-level Auth, or the tenant-aware Auth of `tenantId` when one is given.
   * The Admin SDK keeps one tenant-aware instance per id.
   * @param tenantId The tenant to scope the Auth to.
   * @returns The Auth instance to use.
   */
  authFor(tenantId?: string): TenantAwareAuth | Auth {
    if (!tenantId) {
      return this.auth;
    }

    return this.auth.tenantManager().authForTenant(tenantId);
  }
}
