import { mkdtemp, readdir, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { ConfigService } from '@nestjs/config';
import {
  MAX_UPLOAD_SIZE_BYTES,
  MIME_EXTENSIONS,
  uploadLimits,
} from './upload-validation';
import { LocalStorageProvider } from '../../modules/master/attachment/storage/local-storage.provider';
import { inlineDisposition } from '../../modules/master/attachment/attachment.controller';

describe('uploadLimits (M2)', () => {
  it('membatasi ukuran file 5 MB, jumlah file, dan part teks', () => {
    const limits = uploadLimits(3);
    expect(limits.fileSize).toBe(MAX_UPLOAD_SIZE_BYTES);
    expect(limits.files).toBe(3);
    expect(limits.fields).toBeLessThanOrEqual(100);
    expect(limits.fieldSize).toBeLessThanOrEqual(1024 * 1024);
    expect(limits.parts).toBe(3 + limits.fields);
  });
});

describe('LocalStorageProvider (M2: ekstensi dari mimetype)', () => {
  let dir: string;
  let provider: LocalStorageProvider;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'bulmar-upload-'));
    provider = new LocalStorageProvider(new ConfigService({ UPLOAD_DIR: dir }));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it.each(Object.entries(MIME_EXTENSIONS))(
    'mimetype %s disimpan dengan ekstensi %s walau originalname menipu',
    async (mimeType, extension) => {
      const { storedName } = await provider.save({
        buffer: Buffer.from('x'),
        originalName: 'evil.html',
        mimeType,
        referenceTable: 'orders',
        referenceId: 1,
      });
      expect(storedName.endsWith(extension)).toBe(true);
      expect(storedName).not.toContain('html');
    },
  );

  it('tanpa mimetype: ekstensi aneh/berbahaya dibuang', async () => {
    const weird = await provider.save({
      buffer: Buffer.from('x'),
      originalName: 'a.p<h>p',
      referenceTable: 'orders',
      referenceId: 1,
    });
    expect(weird.storedName).toMatch(/^[0-9a-f-]{36}$/);

    const safe = await provider.save({
      buffer: Buffer.from('x'),
      originalName: 'Scan.PNG',
      referenceTable: 'orders',
      referenceId: 1,
    });
    expect(safe.storedName.endsWith('.png')).toBe(true);
  });

  it('file tersimpan di folder referensi', async () => {
    const { storagePath } = await provider.save({
      buffer: Buffer.from('x'),
      originalName: 'a.png',
      mimeType: 'image/png',
      referenceTable: 'orders',
      referenceId: 5,
    });
    expect(storagePath.startsWith('orders/5/')).toBe(true);
    expect(await readdir(join(dir, 'orders', '5'))).toHaveLength(1);
  });
});

describe('inlineDisposition (M3)', () => {
  it('nama biasa: filename ASCII + filename* ter-encode', () => {
    expect(inlineDisposition('bukti bayar.png')).toBe(
      `inline; filename="bukti bayar.png"; filename*=UTF-8''bukti%20bayar.png`,
    );
  });

  it('tanda kutip, titik-koma, backslash, dan non-ASCII tidak bisa menyisip header lain', () => {
    const header = inlineDisposition('a"; filename=evil.exe; x=\\é.png');
    const fallback = header.split('; filename*=')[0];
    expect(fallback).not.toContain('evil.exe;');
    // satu pasang tanda kutip saja (pembuka & penutup)
    expect(fallback.match(/"/g)).toHaveLength(2);
    expect(header).toContain("filename*=UTF-8''");
  });

  it('CR/LF tidak lolos (header injection)', () => {
    const header = inlineDisposition('a\r\nSet-Cookie: x=1.png');
    expect(header).not.toMatch(/[\r\n]/);
  });
});
