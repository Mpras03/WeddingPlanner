import * as path from 'path';
import * as dotenv from 'dotenv';
import { Client } from 'pg';

// Skrip ini membaca .env di root repo (sama seperti aplikasi) dan HANYA dijalankan manual oleh pemilik
// sistem terhadap database yang dituju. Tidak ada skrip yang terhubung ke DB saat `npm run build/test`.
export function loadEnv(): void {
  dotenv.config({ path: path.resolve(__dirname, '..', '..', '.env') });
}

export function createClient(): Client {
  const sslEnabled = process.env.DB_SSL === 'true';
  return new Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_DATABASE,
    ssl: sslEnabled
      ? { rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED !== 'false' }
      : false,
  });
}

// Argumen CLI sederhana: --flag dan --nama nilai
export function parseArgs(argv: string[]): Record<string, string | true> {
  const result: Record<string, string | true> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) {
      continue;
    }
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      result[key] = next;
      i += 1;
    } else {
      result[key] = true;
    }
  }
  return result;
}
