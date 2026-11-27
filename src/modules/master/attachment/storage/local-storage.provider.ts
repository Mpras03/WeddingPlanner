import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { createReadStream } from 'fs';
import { mkdir, rm, writeFile } from 'fs/promises';
import { extname, join, posix, resolve } from 'path';
import { Readable } from 'stream';
import { MIME_EXTENSIONS } from '../../../../common/upload/upload-validation';
import {
  IStorageProvider,
  SaveFileParams,
  StoredFileLocation,
} from './storage-provider.interface';

@Injectable()
export class LocalStorageProvider implements IStorageProvider {
  private readonly rootDir: string;

  constructor(private readonly configService: ConfigService) {
    this.rootDir = resolve(
      this.configService.get<string>('UPLOAD_DIR') ?? 'uploads',
    );
  }

  async save(params: SaveFileParams): Promise<StoredFileLocation> {
    const storedName = `${randomUUID()}${this.safeExtension(params)}`;
    const storagePath = posix.join(
      params.referenceTable,
      String(params.referenceId),
      storedName,
    );

    await mkdir(this.absolutePath(posix.dirname(storagePath)), {
      recursive: true,
    });
    await writeFile(this.absolutePath(storagePath), params.buffer);

    return { storedName, storagePath };
  }

  async delete(storagePath: string): Promise<void> {
    await rm(this.absolutePath(storagePath), { force: true });
  }

  getStream(storagePath: string): Promise<Readable> {
    return Promise.resolve(createReadStream(this.absolutePath(storagePath)));
  }

  // Ekstensi dari mimetype tervalidasi; fallback ke ekstensi originalname hanya bila polos (huruf/angka).
  // Nama asli dari klien tidak pernah dipakai mentah sebagai nama file tersimpan.
  private safeExtension(params: SaveFileParams): string {
    const fromMime = params.mimeType
      ? MIME_EXTENSIONS[params.mimeType]
      : undefined;
    if (fromMime) {
      return fromMime;
    }
    const fromName = extname(params.originalName).toLowerCase();
    return /^.[a-z0-9]{1,8}$/.test(fromName) ? fromName : '';
  }

  private absolutePath(storagePath: string): string {
    return join(this.rootDir, ...storagePath.split('/'));
  }
}
