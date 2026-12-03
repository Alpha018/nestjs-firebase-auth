import { ExecutionContext } from '@nestjs/common';

import {
  FIREBASE_TOKEN_USER_METADATA,
  FIREBASE_TENANT_METADATA,
} from '../constant/firebase.constant';
import {
  TenantNotAllowedException,
  TenantMismatchException,
} from '../error/firebase-auth.exception';
import { FirebaseAuthStrategyOptions } from '../interface/options.interface';
import { FirebaseGuard } from './firebase.guard';

const makeGuard = (config: FirebaseAuthStrategyOptions | undefined) => {
  const tenantAuth = { verifyIdToken: jest.fn() };
  const provider = {
    getClaimsRoleBase: jest.fn().mockResolvedValue(['admin']),
    authFor: jest.fn().mockReturnValue(tenantAuth),
    auth: { verifyIdToken: jest.fn() },
  };
  const reflector = { getAllAndOverride: jest.fn().mockReturnValue(undefined) };
  const guard = new FirebaseGuard(provider as any, { auth: { config } } as any, reflector as any);
  return { tenantAuth, reflector, provider, guard };
};

const makeContext = (request: any): ExecutionContext =>
  ({
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: jest.fn(),
    getClass: jest.fn(),
  }) as any;

const decoded = (tenant?: string) => ({ firebase: { tenant }, uid: 'u1' });

describe('FirebaseGuard tenants', () => {
  it('legacy: uses project-level verifyIdToken and unchanged role lookup arity', async () => {
    const { provider, guard } = makeGuard({ validateRole: true });
    provider.auth.verifyIdToken.mockResolvedValue(decoded('t1'));
    const request = { headers: { authorization: 'Bearer x' } };

    await expect(guard.canActivate(makeContext(request))).resolves.toBe(true);

    expect(provider.auth.verifyIdToken).toHaveBeenCalledWith('x', false);
    expect(provider.authFor).not.toHaveBeenCalled();
    expect(provider.getClaimsRoleBase).toHaveBeenCalledWith(decoded('t1'), false);
    expect((request as any).metadata[FIREBASE_TENANT_METADATA]).toBeUndefined();
  });

  describe('tenant', () => {
    const tenant = { resolver: (r: any) => r.headers['x-tenant'], allowed: ['t1', 't2'] };

    it('verifies through the tenant auth and attaches the tenant', async () => {
      const { tenantAuth, provider, guard } = makeGuard({ tenant });
      tenantAuth.verifyIdToken.mockResolvedValue(decoded('t1'));
      const request: any = { headers: { authorization: 'Bearer x', 'x-tenant': 't1' } };

      await expect(guard.canActivate(makeContext(request))).resolves.toBe(true);

      expect(provider.authFor).toHaveBeenCalledWith('t1');
      expect(provider.auth.verifyIdToken).not.toHaveBeenCalled();
      expect(request.metadata[FIREBASE_TENANT_METADATA]).toEqual({ tenant: 't1' });
      expect(request.metadata[FIREBASE_TOKEN_USER_METADATA].user.uid).toBe('u1');
    });

    it('rejects a token of another tenant with 401', async () => {
      const { tenantAuth, guard } = makeGuard({ tenant });
      tenantAuth.verifyIdToken.mockResolvedValue(decoded('t2'));
      const request = { headers: { authorization: 'Bearer x', 'x-tenant': 't1' } };

      const error = await guard.canActivate(makeContext(request)).catch((e) => e);
      expect(error).toBeInstanceOf(TenantMismatchException);
      expect(error.getStatus()).toBe(401);
    });

    it('rejects a disallowed tenant before any verify call', async () => {
      const { tenantAuth, provider, guard } = makeGuard({ tenant });
      const request = { headers: { authorization: 'Bearer x', 'x-tenant': 'evil' } };

      const error = await guard.canActivate(makeContext(request)).catch((e) => e);
      expect(error).toBeInstanceOf(TenantNotAllowedException);
      expect(error.getStatus()).toBe(403);
      expect(provider.authFor).not.toHaveBeenCalled();
      expect(provider.auth.verifyIdToken).not.toHaveBeenCalled();
      expect(tenantAuth.verifyIdToken).not.toHaveBeenCalled();
    });

    it('falls back to project-level verify when optional and missing', async () => {
      const { provider, guard } = makeGuard({ tenant });
      provider.auth.verifyIdToken.mockResolvedValue(decoded());
      const request = { headers: { authorization: 'Bearer x' } };

      await expect(guard.canActivate(makeContext(request))).resolves.toBe(true);
      expect(provider.auth.verifyIdToken).toHaveBeenCalledWith('x', false);
    });

    it('uses the token tenant for role lookups', async () => {
      const { tenantAuth, provider, guard } = makeGuard({ validateRole: true, tenant });
      tenantAuth.verifyIdToken.mockResolvedValue(decoded('t1'));
      const request = { headers: { authorization: 'Bearer x', 'x-tenant': 't1' } };

      await guard.canActivate(makeContext(request));

      expect(provider.getClaimsRoleBase).toHaveBeenCalledWith(decoded('t1'), false, 't1');
    });
  });

  it('repeat call with the user already attached skips verification and uses the token tenant', async () => {
    const { tenantAuth, provider, guard } = makeGuard({
      tenant: { resolver: () => 't1', allowed: ['t1'] },
      validateRole: true,
    });
    const request = {
      metadata: { [FIREBASE_TOKEN_USER_METADATA]: { user: decoded('t1') } },
      headers: { authorization: 'Bearer x' },
    };

    await expect(guard.canActivate(makeContext(request))).resolves.toBe(true);
    expect(tenantAuth.verifyIdToken).not.toHaveBeenCalled();
    expect(provider.auth.verifyIdToken).not.toHaveBeenCalled();
    expect(provider.getClaimsRoleBase).toHaveBeenCalledWith(decoded('t1'), false, 't1');
  });

  it('maps an SDK mismatching-tenant-id error to TenantMismatchException', async () => {
    const { tenantAuth, guard } = makeGuard({
      tenant: { resolver: () => 't1', allowed: ['t1'] },
    });
    tenantAuth.verifyIdToken.mockRejectedValue({ code: 'auth/mismatching-tenant-id' });

    await expect(
      guard.canActivate(makeContext({ headers: { authorization: 'Bearer x' } })),
    ).rejects.toBeInstanceOf(TenantMismatchException);
  });
});
