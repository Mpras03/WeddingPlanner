// TRUST_PROXY dibaca dari env: "loopback" (default), angka (jumlah hop), "true"/"false",
// atau daftar subnet/IP yang dipisah koma (format `trust proxy` Express).
export function parseTrustProxy(
  value: string | undefined,
): boolean | number | string | string[] {
  const raw = (value ?? 'loopback').trim();
  if (raw === '') {
    return 'loopback';
  }
  if (raw === 'true') {
    return true;
  }
  if (raw === 'false') {
    return false;
  }
  if (/^\d+$/.test(raw)) {
    return Number(raw);
  }
  if (raw.includes(',')) {
    return raw
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
  }
  return raw;
}
