import { createParamDecorator, ExecutionContext } from '@nestjs/common';

import { FIREBASE_TENANT_METADATA } from '../constant/firebase.constant';

/**
 * Retrieves the tenant id of the authenticated Firebase user from the request metadata.
 *
 * @param data - data passed to the decorator (unused).
 * @param ctx  - NestJS execution context that provides the HTTP request.
 * @returns    Value stored under `FIREBASE_TENANT_METADATA`, or `undefined` when the user has no tenant.
 */
export const TenantFactory = (data: unknown, ctx: ExecutionContext) => {
  const request = ctx.switchToHttp().getRequest();
  return request.metadata?.[FIREBASE_TENANT_METADATA]?.tenant;
};

/**
 * Parameter decorator that injects the tenant id of the authenticated Firebase user.
 */
export const FirebaseTenant = createParamDecorator(TenantFactory);
