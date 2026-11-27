import { isSwaggerEnabled } from './swagger-flag';
import { parseTrustProxy } from './trust-proxy';
import { getRequestMeta } from '../../modules/master/terms/request-meta';
import { strictTracker } from '../throttler/throttler.config';

describe('parseTrustProxy (L2)', () => {
  it('default loopback bila env kosong', () => {
    expect(parseTrustProxy(undefined)).toBe('loopback');
    expect(parseTrustProxy('')).toBe('loopback');
    expect(parseTrustProxy('   ')).toBe('loopback');
  });

  it.each([
    ['true', true],
    ['false', false],
    ['1', 1],
    ['2', 2],
    ['loopback', 'loopback'],
    ['10.0.0.0/8', '10.0.0.0/8'],
    ['loopback, 10.0.0.0/8', ['loopback', '10.0.0.0/8']],
  ])('%p -> %p', (input, expected) => {
    expect(parseTrustProxy(input)).toEqual(expected);
  });
});

describe('isSwaggerEnabled (M4)', () => {
  it('aktif di luar production', () => {
    expect(isSwaggerEnabled({ NODE_ENV: 'development' } as any)).toBe(true);
    expect(isSwaggerEnabled({} as any)).toBe(true);
  });

  it('mati di production kecuali SWAGGER_ENABLED=true', () => {
    expect(isSwaggerEnabled({ NODE_ENV: 'production' } as any)).toBe(false);
    expect(
      isSwaggerEnabled({
        NODE_ENV: 'production',
        SWAGGER_ENABLED: 'true',
      } as any),
    ).toBe(true);
  });

  it('SWAGGER_ENABLED=false mematikan walau bukan production', () => {
    expect(
      isSwaggerEnabled({
        NODE_ENV: 'development',
        SWAGGER_ENABLED: 'false',
      } as any),
    ).toBe(false);
  });
});

describe('getRequestMeta (L2)', () => {
  it('memakai req.ip dan mengabaikan header X-Forwarded-For mentah', () => {
    const meta = getRequestMeta({
      ip: '203.0.113.5',
      headers: { 'x-forwarded-for': '6.6.6.6', 'user-agent': 'jest-agent' },
      socket: { remoteAddress: '10.0.0.1' },
    } as any);
    expect(meta).toEqual({ ipAddress: '203.0.113.5', userAgent: 'jest-agent' });
  });

  it('fallback ke alamat socket bila req.ip kosong', () => {
    const meta = getRequestMeta({
      headers: {},
      socket: { remoteAddress: '10.0.0.1' },
    } as any);
    expect(meta.ipAddress).toBe('10.0.0.1');
    expect(meta.userAgent).toBeNull();
  });

  it('IP dipotong 45 karakter (kolom ip_address) dan user agent 500', () => {
    const meta = getRequestMeta({
      ip: 'x'.repeat(100),
      headers: { 'user-agent': 'u'.repeat(900) },
      socket: {},
    } as any);
    expect(meta.ipAddress).toHaveLength(45);
    expect(meta.userAgent).toHaveLength(500);
  });
});

describe('strictTracker (M1)', () => {
  it('menggabungkan IP dan email huruf kecil', () => {
    expect(
      strictTracker({ ip: '1.2.3.4', body: { email: '  Jane@Example.COM ' } }),
    ).toBe('1.2.3.4|jane@example.com');
  });

  it('tanpa email di body -> hanya IP', () => {
    expect(strictTracker({ ip: '1.2.3.4', body: {} })).toBe('1.2.3.4|');
    expect(strictTracker({ ip: '1.2.3.4' })).toBe('1.2.3.4|');
  });

  it('email non-string tidak merusak tracker', () => {
    expect(strictTracker({ ip: '1.2.3.4', body: { email: { $ne: 1 } } })).toBe(
      '1.2.3.4|',
    );
  });
});
