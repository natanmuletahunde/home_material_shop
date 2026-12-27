import { mkdir, open, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { UploadType } from '@hm/shared';
import express, { type Response, Router } from 'express';
import { model, Schema } from 'mongoose';
import { keyedHash, sameText } from './crypto';
import { AppError } from './errors';
import { STRICT } from './schema';

/**
 * Private files. The app sends and opens them through short-lived links, so large files never pass
 * through the API. The links follow the S3 style: PUT to upload, GET to open.
 */
export interface FileStorage {
  uploadLink(key: string, contentType: UploadType, sizeBytes: number, expiresAt: Date): Promise<string>;
  downloadLink(key: string, contentType: UploadType, expiresAt: Date): Promise<string>;
  /** Size and first bytes of a stored file, or null when it does not exist. */
  inspect(key: string): Promise<{ sizeBytes: number; head: Buffer } | null>;
  remove(key: string): Promise<void>;
}

const startsWith = (head: Buffer, ...bytes: number[]) => bytes.every((byte, i) => head[i] === byte);

/** Looks at the content itself, because a file name or header can claim anything. */
export function detectType(head: Buffer): UploadType | null {
  if (startsWith(head, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (startsWith(head, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WEBP')
    return 'image/webp';
  if (head.toString('latin1', 0, 5) === '%PDF-') return 'application/pdf';
  return null;
}

interface Ticket {
  method: 'PUT' | 'GET';
  key: string;
  contentType: UploadType;
  sizeBytes: number;
  expires: number;
}

/** Storage without an outside provider: this server signs the links and answers them itself. */
export abstract class SignedFileStorage implements FileStorage {
  static readonly PATH = '/files';

  constructor(
    private readonly publicUrl: string,
    private readonly secret: string,
    private readonly now: () => Date,
  ) {}

  abstract inspect(key: string): Promise<{ sizeBytes: number; head: Buffer } | null>;
  abstract remove(key: string): Promise<void>;
  /** Must fail when the file exists, so a document cannot be swapped after it was checked. */
  protected abstract save(key: string, body: Buffer): Promise<void>;
  protected abstract send(key: string, res: Response): Promise<void>;

  private link(ticket: Ticket): string {
    const body = Buffer.from(JSON.stringify(ticket)).toString('base64url');
    return `${this.publicUrl}${SignedFileStorage.PATH}/${body}.${keyedHash(this.secret, 'file', body)}`;
  }

  private readTicket(token: string, method: Ticket['method']): Ticket {
    const [body = '', signature = ''] = token.split('.');
    if (!sameText(signature, keyedHash(this.secret, 'file', body))) throw new AppError('FORBIDDEN');
    const ticket = JSON.parse(Buffer.from(body, 'base64url').toString()) as Ticket;
    if (ticket.method !== method || ticket.expires < this.now().getTime()) throw new AppError('FORBIDDEN');
    return ticket;
  }

  async uploadLink(
    key: string,
    contentType: UploadType,
    sizeBytes: number,
    expiresAt: Date,
  ): Promise<string> {
    return this.link({ method: 'PUT', key, contentType, sizeBytes, expires: expiresAt.getTime() });
  }

  async downloadLink(key: string, contentType: UploadType, expiresAt: Date): Promise<string> {
    return this.link({ method: 'GET', key, contentType, sizeBytes: 0, expires: expiresAt.getTime() });
  }

  router(): Router {
    const router = Router();
    router.put('/:token', express.raw({ type: () => true, limit: '10mb' }), async (req, res) => {
      const ticket = this.readTicket(String(req.params.token), 'PUT');
      const body: unknown = req.body;
      const accepted =
        Buffer.isBuffer(body) &&
        body.length === ticket.sizeBytes &&
        req.get('Content-Type') === ticket.contentType;
      if (!accepted) throw new AppError('UPLOAD_INVALID');
      await this.save(ticket.key, body).catch(() => {
        throw new AppError('UPLOAD_INVALID');
      });
      res.status(200).end();
    });
    router.get('/:token', async (req, res) => {
      const ticket = this.readTicket(String(req.params.token), 'GET');
      res.set({
        'Content-Type': ticket.contentType,
        'Content-Disposition': 'inline',
        'Cache-Control': 'private, no-store',
        'Cross-Origin-Resource-Policy': 'cross-origin',
      });
      await this.send(ticket.key, res);
    });
    return router;
  }
}

/** Local development and tests only: keeps files in a folder. */
export class LocalFileStorage extends SignedFileStorage {
  constructor(
    private readonly folder: string,
    ...links: ConstructorParameters<typeof SignedFileStorage>
  ) {
    super(...links);
  }

  private file(key: string): string {
    if (!/^[\w-]+(\/[\w-]+)*$/.test(key)) throw new Error('Invalid storage key');
    return path.join(this.folder, ...key.split('/'));
  }

  async inspect(key: string): Promise<{ sizeBytes: number; head: Buffer } | null> {
    const file = this.file(key);
    const info = await stat(file).catch(() => null);
    if (!info) return null;
    const handle = await open(file);
    try {
      const { buffer, bytesRead } = await handle.read(Buffer.alloc(16), 0, 16, 0);
      return { sizeBytes: info.size, head: buffer.subarray(0, bytesRead) };
    } finally {
      await handle.close();
    }
  }

  async remove(key: string): Promise<void> {
    await rm(this.file(key), { force: true });
  }

  protected async save(key: string, body: Buffer): Promise<void> {
    const file = this.file(key);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, body, { flag: 'wx' });
  }

  protected async send(key: string, res: Response): Promise<void> {
    res.sendFile(path.resolve(this.file(key)), { cacheControl: false, dotfiles: 'allow' });
  }
}

const fileSchema = new Schema(
  { _id: { type: String, required: true }, data: { type: Buffer, required: true } },
  { ...STRICT, collection: 'files', versionKey: false },
);
export const StoredFileRecord = model('StoredFileRecord', fileSchema);

/**
 * Keeps files inside the database. Fits a demonstration or a small pilot: no further account is needed
 * and backups contain everything. Uploads are smaller than the largest record MongoDB allows (16 MB).
 */
export class DatabaseFileStorage extends SignedFileStorage {
  async inspect(key: string): Promise<{ sizeBytes: number; head: Buffer } | null> {
    const [found] = await StoredFileRecord.aggregate<{ size: number }>([
      { $match: { _id: key } },
      { $project: { size: { $binarySize: '$data' } } },
    ]);
    const data = found && (await StoredFileRecord.findById(key))?.data;
    return data ? { sizeBytes: found.size, head: Buffer.from(data.subarray(0, 16)) } : null;
  }

  async remove(key: string): Promise<void> {
    await StoredFileRecord.deleteOne({ _id: key });
  }

  protected async save(key: string, body: Buffer): Promise<void> {
    await StoredFileRecord.create({ _id: key, data: body });
  }

  protected async send(key: string, res: Response): Promise<void> {
    const file = await StoredFileRecord.findById(key);
    if (!file) throw new AppError('NOT_FOUND');
    res.send(Buffer.from(file.data));
  }
}
