import { ExecutionContext } from '@nestjs/common';

import { FIREBASE_TOKEN_USER_METADATA } from '../constant/firebase.constant';
import { ClaimsGuard } from './claims.guard';

const setup = (tenant: unknown, user: unknown) => {
  const provider = { getClaimsPermissionBase: jest.fn().mockResolvedValue(['p']) };
  const reflector = { getAllAndOverride: jest.fn().mockReturnValue(['p']) };
  const guard = new ClaimsGuard(
    reflector as any,
    provider as any,
    { auth: { config: { tenant } } } as any,
  );
  const context = {
    switchToHttp: () => ({
      getRequest: () => ({ metadata: { [FIREBASE_TOKEN_USER_METADATA]: { user } } }),
    }),
    getHandler: jest.fn(),
    getClass: jest.fn(),
  } as unknown as ExecutionContext;
  return { provider, context, guard };
};

describe('ClaimsGuard tenant lookups', () => {
  const tenantConfig = { resolver: () => 't1', allowed: ['t1'] };

  it('passes the token tenant when tenancy is enabled', async () => {
    const user = { firebase: { tenant: 't1' }, uid: 'u1' };
    const { provider, context, guard } = setup(tenantConfig, user);
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(provider.getClaimsPermissionBase).toHaveBeenCalledWith(user, false, 't1');
  });

  it('keeps the two-argument call when tenancy is disabled', async () => {
    const user = { firebase: { tenant: 't1' }, uid: 'u1' };
    const { provider, context, guard } = setup(undefined, user);
    await guard.canActivate(context);
    expect(provider.getClaimsPermissionBase).toHaveBeenCalledWith(user, false);
  });

  it('keeps the two-argument call when the user has no tenant', async () => {
    const user = { firebase: {}, uid: 'u1' };
    const { provider, context, guard } = setup(tenantConfig, user);
    await guard.canActivate(context);
    expect(provider.getClaimsPermissionBase).toHaveBeenCalledWith(user, false);
  });
});
