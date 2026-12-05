import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { promises as fs } from 'fs';
import * as path from 'path';
import { Repository } from 'typeorm';
import { StoredFile } from './stored-file.entity';
import { AppError } from '../../common/app-error';
import { AuthUser } from '../../common/auth-user';
import { ScopeService } from '../org/scope.service';

const MAX_BYTES = 5 * 1024 * 1024;

/** Recognises the file from its first bytes (the browser-sent type is not trusted). */
function sniff(buf: Buffer): string | null {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length > 4 && buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  return null;
}

@Injectable()
export class FilesService {
  private readonly dir = path.resolve(process.env.UPLOAD_DIR ?? './uploads');

  constructor(
    @InjectRepository(StoredFile) private readonly repo: Repository<StoredFile>,
    private readonly scope: ScopeService,
  ) {}

  async save(file: { buffer: Buffer; originalname: string } | undefined, user: AuthUser) {
    if (!file || file.buffer.length > MAX_BYTES) throw new AppError('FILE_TYPE', HttpStatus.UNPROCESSABLE_ENTITY);
    const mime = sniff(file.buffer);
    if (!mime) throw new AppError('FILE_TYPE', HttpStatus.UNPROCESSABLE_ENTITY);
    const key = `${new Date().toISOString().slice(0, 7)}/${randomUUID()}`;
    await fs.mkdir(path.join(this.dir, path.dirname(key)), { recursive: true });
    await fs.writeFile(path.join(this.dir, key), file.buffer);
    const saved = await this.repo.save(
      this.repo.create({ fileName: path.basename(file.originalname).slice(0, 120), mime, size: file.buffer.length, storageKey: key, createdBy: user.id }),
    );
    return { id: saved.id, fileName: saved.fileName, mime, size: saved.size };
  }

  /** The uploader, anyone signed in for product photos, or anyone who can see the payment/claim/ticket the file is attached to. */
  async read(id: string, user: AuthUser) {
    const f = await this.repo.findOneBy({ id });
    if (!f) throw AppError.notFound('file');
    const [photo] = await this.repo.query(`SELECT 1 FROM products WHERE image_file_id = $1 LIMIT 1`, [id]);
    const [ticket] = photo ? [null] : await this.repo.query(`SELECT 1 FROM tickets WHERE screenshot_file_id = $1 LIMIT 1`, [id]);
    if (f.createdBy !== user.id && !photo && !(ticket && user.permissions.includes('tickets.manage'))) {
      const [ref] = await this.repo.query(
        `SELECT distributor_id FROM payments WHERE proof_file_id = $1
         UNION ALL SELECT distributor_id FROM claims WHERE $1 = ANY(photo_file_ids) LIMIT 1`,
        [id],
      );
      if (!ref) throw AppError.forbidden();
      await this.scope.assertDistributor(user, ref.distributor_id);
    }
    return { file: f, data: await fs.readFile(path.join(this.dir, f.storageKey)) };
  }

  async assertUsable(id: string, user: AuthUser) {
    const f = await this.repo.findOneBy({ id });
    if (!f) throw AppError.notFound('file');
    if (f.createdBy !== user.id) throw AppError.forbidden();
  }
}
