import { createHash } from 'crypto';

// JSONB Postgres tidak menjaga urutan key object, jadi hash dihitung dari JSON yang key-nya
// diurutkan supaya hasilnya sama baik dihitung dari body request maupun dari data hasil query.
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    const entries = Object.keys(value as Record<string, unknown>)
      .filter((key) => (value as Record<string, unknown>)[key] !== undefined)
      .sort()
      .map(
        (key) =>
          `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`,
      );
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value);
}

export function hashTermsContent(title: string, content: unknown): string {
  return createHash('sha256')
    .update(canonicalJson({ title, content }))
    .digest('hex');
}
