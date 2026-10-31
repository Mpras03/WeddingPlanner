import { canonicalJson, hashTermsContent } from './terms-hash';

describe('terms-hash', () => {
  it('urutan key object tidak mempengaruhi hasil (JSONB mengurutkan ulang key)', () => {
    expect(canonicalJson({ text: 'a', kind: 'paragraph' })).toBe(
      canonicalJson({ kind: 'paragraph', text: 'a' }),
    );
  });

  it('urutan elemen array tetap berpengaruh', () => {
    expect(canonicalJson(['a', 'b'])).not.toBe(canonicalJson(['b', 'a']));
  });

  it('hash berubah bila judul atau isi berubah', () => {
    const content = [{ kind: 'paragraph', text: 'Pasal 1' }];
    const base = hashTermsContent('S&K', content);
    expect(base).toMatch(/^[0-9a-f]{64}$/);
    expect(hashTermsContent('S&K', content)).toBe(base);
    expect(hashTermsContent('S&K v2', content)).not.toBe(base);
    expect(
      hashTermsContent('S&K', [{ kind: 'paragraph', text: 'Pasal 1.' }]),
    ).not.toBe(base);
  });
});
