import { checkEnv, validateEnv } from './env.validation';

const SECRET_32 = 'x'.repeat(32);

const valid = {
  DB_HOST: 'localhost',
  DB_PORT: '5432',
  DB_USERNAME: 'u',
  DB_PASSWORD: 'p',
  DB_DATABASE: 'd',
  JWT_SECRET: SECRET_32,
  JWT_EXPIRES_IN: '1d',
  CRYPTO_SECRET_KEY: SECRET_32,
  RESEND_API_KEY: 're_x',
  MAIL_FROM_ADDRESS: 'no-reply@example.com',
  PASSWORD_ESCROW_PUBLIC_KEY: 'base64pem',
};

describe('env validation (M6)', () => {
  it('konfigurasi lengkap lolos tanpa error / peringatan', () => {
    expect(checkEnv({ ...valid, NODE_ENV: 'production' })).toEqual({
      errors: [],
      warnings: [],
    });
  });

  it('key wajib yang hilang = error di semua environment', () => {
    const { DB_HOST, JWT_SECRET, ...rest } = valid;
    const result = checkEnv(rest);
    expect(result.errors).toEqual(
      expect.arrayContaining([
        'Env DB_HOST wajib diisi',
        'Env JWT_SECRET wajib diisi',
      ]),
    );
    expect(() => validateEnv(rest)).toThrow(/DB_HOST/);
    void DB_HOST;
    void JWT_SECRET;
  });

  it('secret < 32 karakter: peringatan di dev, error di production', () => {
    const shortSecrets = {
      ...valid,
      JWT_SECRET: 'pendek',
      CRYPTO_SECRET_KEY: 'pendek',
    };
    const dev = checkEnv({ ...shortSecrets, NODE_ENV: 'development' });
    expect(dev.errors).toEqual([]);
    expect(dev.warnings).toHaveLength(2);

    const prod = checkEnv({ ...shortSecrets, NODE_ENV: 'production' });
    expect(prod.errors).toHaveLength(2);
    expect(() =>
      validateEnv({ ...shortSecrets, NODE_ENV: 'production' }),
    ).toThrow(/terlalu pendek/);
  });

  it('PASSWORD_ESCROW_PUBLIC_KEY / RESEND_API_KEY: wajib di production, peringatan di dev', () => {
    const { PASSWORD_ESCROW_PUBLIC_KEY, RESEND_API_KEY, ...rest } = valid;
    void PASSWORD_ESCROW_PUBLIC_KEY;
    void RESEND_API_KEY;
    expect(checkEnv({ ...rest, NODE_ENV: 'production' }).errors).toEqual(
      expect.arrayContaining([
        'Env PASSWORD_ESCROW_PUBLIC_KEY wajib diisi di production',
        'Env RESEND_API_KEY wajib diisi di production',
      ]),
    );
    const dev = checkEnv(rest);
    expect(dev.errors).toEqual([]);
    expect(dev.warnings.length).toBeGreaterThan(0);
  });

  it('DB_PORT harus angka', () => {
    expect(checkEnv({ ...valid, DB_PORT: 'abc' }).errors).toContain(
      'Env DB_PORT harus berupa angka',
    );
  });

  it('pesan error/peringatan tidak pernah memuat nilai secret', () => {
    const result = checkEnv({
      ...valid,
      JWT_SECRET: 'rahasia-pendek-123',
      NODE_ENV: 'production',
    });
    expect(JSON.stringify(result)).not.toContain('rahasia-pendek-123');
  });

  it('validateEnv mengembalikan config apa adanya bila valid', () => {
    expect(validateEnv(valid)).toBe(valid);
  });
});
