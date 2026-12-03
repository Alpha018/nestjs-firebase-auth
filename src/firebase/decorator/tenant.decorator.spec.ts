import { ExecutionContext } from '@nestjs/common';

import { FIREBASE_TENANT_METADATA } from '../constant/firebase.constant';
import { TenantFactory } from './tenant.decorator';

const buildContext = (request: unknown): ExecutionContext =>
  ({
    switchToHttp: () => ({ getRequest: () => request }),
  }) as unknown as ExecutionContext;

describe('Firebase Tenant Decorator - Unit Test', () => {
  it('should return the tenant stored in the request metadata', () => {
    const request = { metadata: { [FIREBASE_TENANT_METADATA]: { tenant: 'tenant-a' } } };

    expect(TenantFactory(null, buildContext(request))).toBe('tenant-a');
  });

  it('should return undefined when the user has no tenant', () => {
    const request = { metadata: { [FIREBASE_TENANT_METADATA]: { tenant: undefined } } };

    expect(TenantFactory(null, buildContext(request))).toBeUndefined();
  });

  it('should return undefined when no metadata was attached to the request', () => {
    expect(TenantFactory(null, buildContext({}))).toBeUndefined();
  });
});
