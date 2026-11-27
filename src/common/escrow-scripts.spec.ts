import { spawnSync } from 'child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { ConfigService } from '@nestjs/config';
import { CryptographyService } from '../modules/master/cryptography/cryptography.service';
import { PasswordService } from '../modules/master/cryptography/password.service';
import { decryptEscrow, generateEscrowKeypair } from '../../scripts/lib/escrow';

// Menguji alur escrow end-to-end TANPA database: keypair sementara -> PasswordService.hashForStorage
// -> logika scripts/decrypt-password.ts (decryptEscrow) mengembalikan plaintext yang sama.
jest.setTimeout(120_000);

const PLAIN = 'Passw0rd!x';

function buildPasswordService(publicKeyBase64: string) {
  process.env.CRYPTO_SECRET_KEY = 'unit-test-crypto-secret-0123456789-abcdef';
  return new PasswordService(
    new CryptographyService(),
    new ConfigService({ PASSWORD_ESCROW_PUBLIC_KEY: publicKeyBase64 }),
  );
}

describe('escrow password (scripts)', () => {
  it('hashForStorage -> decryptEscrow mengembalikan password asli', async () => {
    const keys = generateEscrowKeypair(undefined, 2048);
    const { passwordEncrypted } = await buildPasswordService(
      keys.publicKeyBase64,
    ).hashForStorage(PLAIN);
    expect(decryptEscrow(keys.privateKeyPem, passwordEncrypted as string)).toBe(
      PLAIN,
    );
  });

  it('private key terenkripsi passphrase: hanya terbuka dengan passphrase yang benar', async () => {
    const keys = generateEscrowKeypair('rahasia-passphrase', 2048);
    expect(keys.privateKeyPem).toContain('ENCRYPTED PRIVATE KEY');
    const { passwordEncrypted } = await buildPasswordService(
      keys.publicKeyBase64,
    ).hashForStorage(PLAIN);

    expect(
      decryptEscrow(
        keys.privateKeyPem,
        passwordEncrypted as string,
        'rahasia-passphrase',
      ),
    ).toBe(PLAIN);
    expect(() =>
      decryptEscrow(keys.privateKeyPem, passwordEncrypted as string, 'salah'),
    ).toThrow();
    expect(() =>
      decryptEscrow(keys.privateKeyPem, passwordEncrypted as string),
    ).toThrow();
  });

  it('keypair lain tidak bisa membuka escrow (server tidak bisa mendekripsi tanpa private key)', async () => {
    const owner = generateEscrowKeypair(undefined, 2048);
    const stranger = generateEscrowKeypair(undefined, 2048);
    const { passwordEncrypted } = await buildPasswordService(
      owner.publicKeyBase64,
    ).hashForStorage(PLAIN);
    expect(() =>
      decryptEscrow(stranger.privateKeyPem, passwordEncrypted as string),
    ).toThrow();
  });

  describe('scripts/generate-escrow-keypair.ts', () => {
    const tsNode = resolve(__dirname, '../../node_modules/ts-node/dist/bin.js');
    const script = resolve(
      __dirname,
      '../../scripts/generate-escrow-keypair.ts',
    );
    const run = (...args: string[]) =>
      spawnSync(
        process.execPath,
        [tsNode, '--transpile-only', script, ...args],
        {
          encoding: 'utf8',
          cwd: resolve(__dirname, '../..'),
        },
      );

    it('menulis private key di luar repo, mencetak public key base64 untuk env, tidak menimpa file', () => {
      const dir = mkdtempSync(join(tmpdir(), 'bulmar-escrow-'));
      try {
        const out = join(dir, 'private.pem');
        const first = run('--out', out);
        expect(first.status).toBe(0);
        expect(existsSync(out)).toBe(true);
        expect(readFileSync(out, 'utf8')).toContain('PRIVATE KEY');

        const line = first.stdout
          .split('\n')
          .find((l) => l.startsWith('PASSWORD_ESCROW_PUBLIC_KEY='));
        expect(line).toBeDefined();
        const pem = Buffer.from(
          (line as string).split('=')[1].trim(),
          'base64',
        ).toString('utf8');
        expect(pem).toContain('BEGIN PUBLIC KEY');
        // private key tidak pernah dicetak ke stdout
        expect(first.stdout).not.toContain('PRIVATE KEY');

        const second = run('--out', out);
        expect(second.status).not.toBe(0);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('menolak menulis private key di dalam repo', () => {
      const result = run(
        '--out',
        resolve(__dirname, '../../escrow-private.pem'),
      );
      expect(result.status).not.toBe(0);
      expect(existsSync(resolve(__dirname, '../../escrow-private.pem'))).toBe(
        false,
      );
    });
  });
});
