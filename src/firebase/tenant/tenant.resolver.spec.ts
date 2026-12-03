import {
  TenantNotAllowedException,
  TenantMismatchException,
} from '../error/firebase-auth.exception';
import { TenantResolver } from './tenant.resolver';

const decoded = (tenant?: string) => ({ firebase: { tenant }, uid: 'u' }) as any;
const options = (extra = {}) => ({
  resolver: (r: any) => r.tenant,
  allowed: ['t1', 't2'],
  ...extra,
});

describe('TenantResolver', () => {
  describe('without options', () => {
    const tenants = new TenantResolver();

    it('is a no-op', async () => {
      await expect(tenants.resolve({ tenant: 't1' })).resolves.toBeUndefined();
      await expect(tenants.assertToken(decoded('x'), 'y')).resolves.toBeUndefined();
      expect(tenants.claimsLookup(decoded('t1'))).toEqual([]);
      expect(tenants.metadataFor(decoded('t1'))).toBeUndefined();
    });
  });

  describe('resolve', () => {
    it('returns an allowed id', async () => {
      await expect(new TenantResolver(options()).resolve({ tenant: 't1' })).resolves.toBe('t1');
    });

    it('rejects a disallowed id', async () => {
      await expect(new TenantResolver(options()).resolve({ tenant: 'x' })).rejects.toBeInstanceOf(
        TenantNotAllowedException,
      );
    });

    it('rejects a missing id only when required', async () => {
      await expect(new TenantResolver(options()).resolve({})).resolves.toBeUndefined();
      await expect(
        new TenantResolver(options({ required: true })).resolve({}),
      ).rejects.toBeInstanceOf(TenantNotAllowedException);
    });

    it('supports sync and async predicates', async () => {
      const yes = new TenantResolver(options({ allowed: async (id: string) => id === 'p' }));
      await expect(yes.resolve({ tenant: 'p' })).resolves.toBe('p');
      await expect(yes.resolve({ tenant: 'q' })).rejects.toBeInstanceOf(TenantNotAllowedException);
      const sync = new TenantResolver(options({ allowed: () => false }));
      await expect(sync.resolve({ tenant: 'p' })).rejects.toBeInstanceOf(TenantNotAllowedException);
    });
  });

  describe('assertToken', () => {
    const tenants = new TenantResolver(options());

    it('rejects a token of another tenant', async () => {
      await expect(tenants.assertToken(decoded('t2'), 't1')).rejects.toBeInstanceOf(
        TenantMismatchException,
      );
    });

    it('rejects a disallowed token tenant when nothing was resolved', async () => {
      await expect(tenants.assertToken(decoded('x'))).rejects.toBeInstanceOf(
        TenantNotAllowedException,
      );
    });

    it('accepts matching and tenantless tokens', async () => {
      await expect(tenants.assertToken(decoded('t1'), 't1')).resolves.toBeUndefined();
      await expect(tenants.assertToken(decoded())).resolves.toBeUndefined();
    });
  });

  describe('claimsLookup and metadataFor', () => {
    const tenants = new TenantResolver(options());

    it('spreads the token tenant only when present', () => {
      expect(tenants.claimsLookup(decoded('t1'))).toEqual(['t1']);
      expect(tenants.claimsLookup(decoded())).toEqual([]);
    });

    it('builds the metadata value', () => {
      expect(tenants.metadataFor(decoded('t1'))).toEqual({ tenant: 't1' });
      expect(tenants.metadataFor(decoded())).toEqual({ tenant: undefined });
    });
  });
});
