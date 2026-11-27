import * as crypto from 'crypto';

// Logika escrow password yang dipakai skrip lokal (generate keypair & decrypt) — dipisah dari akses DB
// supaya bisa diuji tanpa database (lihat src/common/escrow-scripts.spec.ts).

export interface EscrowKeypair {
  publicKeyPem: string;
  // PEM PKCS#8; terenkripsi (aes-256-cbc) bila passphrase diberikan.
  privateKeyPem: string;
  // Nilai untuk env PASSWORD_ESCROW_PUBLIC_KEY (PEM di-encode base64, satu baris).
  publicKeyBase64: string;
}

export function generateEscrowKeypair(
  passphrase?: string,
  modulusLength = 4096,
): EscrowKeypair {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: passphrase
      ? { type: 'pkcs8', format: 'pem', cipher: 'aes-256-cbc', passphrase }
      : { type: 'pkcs8', format: 'pem' },
  });
  return {
    publicKeyPem: publicKey,
    privateKeyPem: privateKey,
    publicKeyBase64: Buffer.from(publicKey, 'utf8').toString('base64'),
  };
}

// Membuka nilai master.users.password_encrypted (RSA-OAEP-SHA256, base64) dengan private key.
export function decryptEscrow(
  privateKeyPem: string,
  encryptedBase64: string,
  passphrase?: string,
): string {
  return crypto
    .privateDecrypt(
      {
        key: privateKeyPem,
        passphrase,
        padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
        oaepHash: 'sha256',
      },
      Buffer.from(encryptedBase64, 'base64'),
    )
    .toString('utf8');
}
