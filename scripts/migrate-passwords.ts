/**
 * Migrasi sekali jalan: password_hash lama (AES reversible, format "iv:cipher") -> bcrypt cost 12
 * + password_encrypted (escrow RSA-OAEP-SHA256).
 *
 *   npx ts-node --transpile-only scripts/migrate-passwords.ts            # dry-run (default, tidak menulis apa pun)
 *   npx ts-node --transpile-only scripts/migrate-passwords.ts --apply    # menulis ke database
 *
 * - Idempotent: baris yang sudah bcrypt ("$2...") dilewati; aman dijalankan ulang.
 * - Password tidak berubah, jadi password_changed_at TIDAK disentuh (sesi aktif tidak dicabut).
 * - Membutuhkan .env: DB_*, CRYPTO_SECRET_KEY (untuk membuka hash lama), PASSWORD_ESCROW_PUBLIC_KEY.
 * - Jalankan HANYA terhadap database yang Anda maksud, setelah sql/20261127_password_hardening.sql.
 * - Setelah selesai, rotasi CRYPTO_SECRET_KEY: semua cipherText lama (termasuk nilai password_hash lama
 *   yang mungkin sudah bocor) menjadi tidak bisa dibuka.
 */
import { ConfigService } from '@nestjs/config';
import { CryptographyService } from '../src/modules/master/cryptography/cryptography.service';
import { PasswordService } from '../src/modules/master/cryptography/password.service';
import { createClient, loadEnv, parseArgs } from './lib/db';

const BATCH_SIZE = 100;

async function main() {
  loadEnv();
  const args = parseArgs(process.argv.slice(2));
  const apply = args.apply === true;

  if (!process.env.PASSWORD_ESCROW_PUBLIC_KEY) {
    console.error('PASSWORD_ESCROW_PUBLIC_KEY belum diisi — menolak migrasi tanpa escrow.');
    process.exit(1);
  }
  if (!process.env.CRYPTO_SECRET_KEY) {
    console.error('CRYPTO_SECRET_KEY belum diisi.');
    process.exit(1);
  }

  const passwordService = new PasswordService(
    new CryptographyService(),
    new ConfigService(process.env as Record<string, unknown>),
  );
  const cryptography = new CryptographyService();

  const client = createClient();
  await client.connect();
  console.log(apply ? 'MODE: APPLY (menulis ke database)' : 'MODE: DRY-RUN (tidak menulis; tambahkan --apply)');

  const stats = { total: 0, migrated: 0, alreadyBcrypt: 0, empty: 0, undecryptable: 0, failed: 0, raced: 0 };
  try {
    let lastId = 0;
    for (;;) {
      const { rows } = await client.query<{ id: number; password_hash: string | null }>(
        'SELECT id, password_hash FROM master.users WHERE id > $1 ORDER BY id ASC LIMIT $2',
        [lastId, BATCH_SIZE],
      );
      if (rows.length === 0) {
        break;
      }

      for (const row of rows) {
        lastId = row.id;
        stats.total += 1;

        if (!row.password_hash) {
          stats.empty += 1;
          continue;
        }
        if (passwordService.isBcryptHash(row.password_hash)) {
          stats.alreadyBcrypt += 1;
          continue;
        }

        let plain: string;
        try {
          plain = cryptography.decrypt(row.password_hash);
        } catch {
          stats.undecryptable += 1;
          console.warn(`user id=${row.id}: hash lama tidak bisa dibuka (dilewati)`);
          continue;
        }

        if (!apply) {
          stats.migrated += 1;
          continue;
        }

        let record;
        try {
          record = await passwordService.hashForStorage(plain);
        } catch (error: any) {
          // mis. password lama > 72 byte: dilewati, tetap login lewat jalur legacy sampai diganti
          stats.failed += 1;
          console.warn(`user id=${row.id}: gagal membuat hash baru (${error.message}); dilewati`);
          continue;
        }
        // WHERE password_hash = lama: kalau user mengganti password di tengah migrasi, baris itu tidak ditimpa
        const result = await client.query(
          'UPDATE master.users SET password_hash = $1, password_encrypted = $2 WHERE id = $3 AND password_hash = $4',
          [record.passwordHash, record.passwordEncrypted, row.id, row.password_hash],
        );
        if (result.rowCount === 1) {
          stats.migrated += 1;
        } else {
          stats.raced += 1;
        }
      }
    }
  } finally {
    await client.end();
  }

  console.log(
    `Selesai. total=${stats.total} ${apply ? 'dimigrasi' : 'akan dimigrasi'}=${stats.migrated} ` +
      `sudah-bcrypt=${stats.alreadyBcrypt} kosong=${stats.empty} tidak-bisa-dibuka=${stats.undecryptable} ` +
      `gagal-hash=${stats.failed} berubah-saat-migrasi=${stats.raced}`,
  );
}

main().catch((error: Error) => {
  console.error(`Gagal: ${error.message}`);
  process.exit(1);
});
