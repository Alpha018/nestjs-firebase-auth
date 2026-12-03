import { getApps, getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

import { FirebaseProvider } from './firebase.provider';

jest.mock('firebase-admin/app', () => ({
  initializeApp: jest.fn(),
  getApps: jest.fn(),
  getApp: jest.fn(),
  cert: jest.fn(),
}));

jest.mock('firebase-admin/auth', () => ({
  getAuth: jest.fn(),
}));

describe('FirebaseProvider tenants and session cookies', () => {
  const tenantAuth = {
    setCustomUserClaims: jest.fn(),
    createSessionCookie: jest.fn(),
    verifySessionCookie: jest.fn(),
    getUser: jest.fn(),
  };
  const projectAuth = {
    tenantManager: jest.fn().mockReturnValue({
      authForTenant: jest.fn().mockReturnValue(tenantAuth),
    }),
    verifySessionCookie: jest.fn(),
    createSessionCookie: jest.fn(),
    getUser: jest.fn(),
  };
  let provider: FirebaseProvider;

  beforeEach(() => {
    jest.clearAllMocks();
    (getApps as jest.Mock).mockReturnValue([{}]);
    (getApp as jest.Mock).mockReturnValue({});
    (getAuth as jest.Mock).mockReturnValue(projectAuth);
    projectAuth.tenantManager.mockReturnValue({
      authForTenant: jest.fn().mockReturnValue(tenantAuth),
    });
    provider = new FirebaseProvider({} as any);
  });

  it('authFor returns the project auth without a tenant and delegates to the SDK otherwise', () => {
    const authForTenant = jest.fn().mockReturnValue(tenantAuth);
    projectAuth.tenantManager.mockReturnValue({ authForTenant });

    expect(provider.authFor()).toBe(projectAuth);
    expect(projectAuth.tenantManager).not.toHaveBeenCalled();
    expect(provider.authFor('t1')).toBe(tenantAuth);
    expect(authForTenant).toHaveBeenCalledWith('t1');
  });

  it('reads permission claims and writes claims through the tenant auth', async () => {
    tenantAuth.getUser.mockResolvedValue({ customClaims: { permissions: ['p'], roles: ['r'] } });
    const user = { uid: 'u1' } as any;

    await expect(provider.getClaimsPermissionBase(user, false, 't1')).resolves.toEqual(['p']);

    await provider.setClaimsPermissionBase('u1', ['q'], 't1');
    expect(tenantAuth.setCustomUserClaims).toHaveBeenCalledWith('u1', {
      permissions: ['q'],
      roles: ['r'],
    });

    await provider.setClaimsBase('u1', { x: 1 }, 't1');
    expect(tenantAuth.setCustomUserClaims).toHaveBeenCalledWith('u1', {
      permissions: ['p'],
      roles: ['r'],
      x: 1,
    });
    expect(projectAuth.getUser).not.toHaveBeenCalled();
  });

  it('verifies a session cookie on the tenant auth', async () => {
    await provider.verifySessionCookie('c', false, 't1');
    expect(tenantAuth.verifySessionCookie).toHaveBeenCalledWith('c', false);
  });

  it('looks claims up on the tenant auth only when a tenant is given', async () => {
    tenantAuth.getUser.mockResolvedValue({ customClaims: { roles: ['a'] } });
    projectAuth.getUser.mockResolvedValue({ customClaims: { roles: ['b'] } });
    const user = { uid: 'u1' } as any;

    await expect(provider.getClaimsRoleBase(user, false, 't1')).resolves.toEqual(['a']);
    await expect(provider.getClaimsRoleBase(user, false)).resolves.toEqual(['b']);
  });

  it('writes claims through the tenant auth', async () => {
    tenantAuth.getUser.mockResolvedValue({ customClaims: {} });
    await provider.setClaimsRoleBase('u1', ['a'], 't1');
    expect(tenantAuth.setCustomUserClaims).toHaveBeenCalledWith('u1', { roles: ['a'] });
  });

  it('creates and verifies session cookies, tenant-aware when given', async () => {
    await provider.createSessionCookie('idt', 1000, 't1');
    expect(tenantAuth.createSessionCookie).toHaveBeenCalledWith('idt', { expiresIn: 1000 });

    await provider.verifySessionCookie('c', true);
    expect(projectAuth.verifySessionCookie).toHaveBeenCalledWith('c', true);
  });
});
