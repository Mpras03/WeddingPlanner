/**
 * Membuka escrow password SATU user (dipakai pemilik sistem, mis. untuk bantuan akses/kepatuhan).
 *
 *   npx ts-node --transpile-only scripts/decrypt-password.ts --key D:\\rahasia\\bulmar-escrow-private.pem --email user@example.com
 *   (opsional) --passphrase-env ESCROW_PASSPHRASE   bila private key dienkripsi passphrase
 *
 * - Membaca master.users.password_encrypted dari database di .env, lalu mendekripsinya dengan private key
 *   LOKAL (--key). Private key tidak pernah dikirim ke mana pun; server aplikasi tidak memilikinya.
 * - Mencetak password plaintext ke terminal — pastikan terminal/riwayat aman. Jangan dijalankan di server.
 */
import * as fs from 'fs';
import * as path from 'path';
import { createClient, loadEnv, parseArgs } from './lib/db';
import { decryptEscrow } from './lib/escrow';

async function main() {
  loadEnv();
  const args = parseArgs(process.argv.slice(2));
  const keyPath = typeof args.key === 'string' ? path.resolve(args.key) : undefined;
  const email = typeof args.email === 'string' ? args.email.trim().toLowerCase() : undefined;
  if (!keyPath || !email) {
    console.error('Pemakaian: --key <private.pem> --email <email> [--passphrase-env NAMA_ENV]');
    process.exit(1);
  }

  let passphrase: string | undefined;
  if (typeof args['passphrase-env'] === 'string') {
    passphrase = process.env[args['passphrase-env']];
    if (!passphrase) {
      console.error(`Env ${args['passphrase-env']} kosong.`);
      process.exit(1);
    }
  }

  const privateKeyPem = fs.readFileSync(keyPath, 'utf8');

  const client = createClient();
  await client.connect();
  try {
    const { rows } = await client.query<{ password_encrypted: string | null }>(
      'SELECT password_encrypted FROM master.users WHERE lower(email) = $1',
      [email],
    );
    if (rows.length === 0) {
      console.error('User tidak ditemukan.');
      process.exit(1);
    }
    if (!rows[0].password_encrypted) {
      console.error(
        'password_encrypted kosong untuk user ini (belum dimigrasi — login sekali atau jalankan scripts/migrate-passwords.ts).',
      );
      process.exit(1);
    }
    console.log(decryptEscrow(privateKeyPem, rows[0].password_encrypted, passphrase));
  } finally {
    await client.end();
  }
}

main().catch((error: Error) => {
  console.error(`Gagal: ${error.message}`);
  process.exit(1);
});
