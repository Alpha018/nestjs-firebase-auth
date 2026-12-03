import { DecodedIdToken } from 'firebase-admin/auth';

import {
  TenantNotAllowedException,
  TenantMismatchException,
} from '../error/firebase-auth.exception';
import { FirebaseTenantOptions } from '../interface/options.interface';

/**
 * Resolves the tenant of a request and validates it against the verified token.
 * Every method does nothing when tenancy is not configured.
 */
export class TenantResolver {
  /**
   * Creates an instance of TenantResolver.
   * @param options Tenant options. When omitted, tenancy is disabled.
   */
  constructor(private readonly options?: FirebaseTenantOptions) {}

  /**
   * Resolves the tenant of the request through the configured resolver.
   * @param request The incoming HTTP request object.
   * @returns The tenant id, or `undefined` if tenancy is disabled or the request has none and it is not required.
   * @throws {TenantNotAllowedException} If a required tenant is missing or the tenant is not allowed.
   */
  async resolve(request: any): Promise<undefined | string> {
    if (!this.options) {
      return undefined;
    }

    const tenantId = (await this.options.resolver(request)) || undefined;

    if (!tenantId) {
      if (this.options.required) {
        throw new TenantNotAllowedException();
      }
      return undefined;
    }

    if (!(await this.isAllowed(tenantId))) {
      throw new TenantNotAllowedException();
    }

    return tenantId;
  }

  /**
   * Checks the tenant claim of a verified token. The claim is the source of truth: it must
   * match the resolved tenant and be allowed.
   * @param decoded The decoded Firebase token.
   * @param resolved The tenant resolved for the request, if any.
   * @throws {TenantMismatchException} If the token belongs to a different tenant than the resolved one.
   * @throws {TenantNotAllowedException} If the tenant of the token is not allowed.
   */
  async assertToken(decoded: DecodedIdToken, resolved?: string): Promise<void> {
    if (!this.options) {
      return;
    }

    const tokenTenant = decoded?.firebase?.tenant;

    if (resolved && tokenTenant !== resolved) {
      throw new TenantMismatchException();
    }

    if (tokenTenant && !(await this.isAllowed(tokenTenant))) {
      throw new TenantNotAllowedException();
    }
  }

  /**
   * Builds the trailing arguments for claims lookups. The result is empty when tenancy is
   * disabled or the token has no tenant, which keeps the call identical to one made without tenancy.
   * @param decoded The decoded Firebase token.
   * @returns A list with the tenant id of the token, or an empty list.
   */
  claimsLookup(decoded: DecodedIdToken): [string] | [] {
    const tenant = this.options ? decoded?.firebase?.tenant : undefined;
    return tenant ? [tenant] : [];
  }

  /**
   * Builds the request metadata value for the tenant of the user.
   * @param decoded The decoded Firebase token.
   * @returns The metadata value, or `undefined` if tenancy is disabled.
   */
  metadataFor(decoded: DecodedIdToken): { tenant: undefined | string } | undefined {
    return this.options ? { tenant: decoded?.firebase?.tenant } : undefined;
  }

  /**
   * Checks a tenant id against the `allowed` option, which is a list or a predicate.
   * @param tenantId The tenant id to check.
   * @returns `true` if the tenant is allowed.
   */
  private async isAllowed(tenantId: string): Promise<boolean> {
    const { allowed } = this.options!;
    return typeof allowed === 'function' ? allowed(tenantId) : allowed.includes(tenantId);
  }
}
