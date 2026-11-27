/**
 * Membuat keypair RSA-4096 untuk escrow password.
 *
 *   npx ts-node --transpile-only scripts/generate-escrow-keypair.ts --out D:\\rahasia\\bulmar-escrow-private.pem
 *   (opsional) --passphrase-env ESCROW_PASSPHRASE   -> private key dienkripsi dengan passphrase dari env itu
 *
 * - Private key ditulis ke path --out (izin 0600, tidak menimpa file yang sudah ada). Simpan di password
 *   manager / penyimpanan offline. JANGAN taruh di server maupun di repo (skrip menolak path di dalam repo).
 * - Public key dicetak sebagai base64 satu baris -> isi env PASSWORD_ESCROW_PUBLIC_KEY di server.
 * - Skrip ini tidak menyentuh database.
 */
import * as fs from 'fs';
import * as path from 'path';
import { generateEscrowKeypair } from './lib/escrow';
import { parseArgs } from './lib/db';

function isInside(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const out = typeof args.out === 'string' ? path.resolve(args.out) : undefined;
  if (!out) {
    console.error('Wajib: --out <path file private key (.pem)>, di LUAR repo ini.');
    process.exit(1);
  }

  const repoRoot = path.resolve(__dirname, '..');
  if (isInside(repoRoot, out)) {
    console.error(`Menolak menulis private key di dalam repo (${repoRoot}). Pilih path di luar repo.`);
    process.exit(1);
  }
  if (fs.existsSync(out)) {
    console.error(`File sudah ada: ${out}. Tidak menimpa; pilih nama lain.`);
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

  const keypair = generateEscrowKeypair(passphrase);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, keypair.privateKeyPem, { mode: 0o600, flag: 'wx' });

  console.log(`Private key ditulis ke: ${out}${passphrase ? ' (terenkripsi passphrase)' : ''}`);
  console.log('Simpan di password manager/offline. Server TIDAK boleh memiliki file ini.\n');
  console.log('Isi env server berikut (satu baris):');
  console.log(`PASSWORD_ESCROW_PUBLIC_KEY=${keypair.publicKeyBase64}`);
}

main();
