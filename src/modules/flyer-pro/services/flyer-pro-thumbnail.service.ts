import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import * as fs from 'fs/promises';
import * as path from 'path';
import { Repository } from 'typeorm';
import { resolveUploadsDir } from '../../../common/config/uploads-dir';
import { writeFileAtomic } from '../../../shared/fs/write-file-atomic';
import { thumbnailRelativePath, thumbnailUrlOf } from '../domain/flyer-pro-thumbnail.rules';
import { flyerProNotFound } from '../domain/flyer-pro.errors';
import { FlyerProDocument } from '../entities/flyer-pro-document.entity';
import { encodeThumbnail } from './flyer-pro-thumbnail-encode';

/**
 * A miniatura da primeira página (enviada pelo navegador ao exportar). Guarda só o arquivo e a coluna `thumbnailUrl`:
 * não muda `revision`, `updatedAt` nem `updatedByUserId` (A-8) e não pede `expectedRevision`. Repetir o envio troca o
 * arquivo e o `v` da URL; nenhum efeito se duplica.
 */
@Injectable()
export class FlyerProThumbnailService {
  private readonly uploadsDir: string;

  constructor(
    @InjectRepository(FlyerProDocument) private readonly documents: Repository<FlyerProDocument>,
    config: ConfigService,
  ) {
    this.uploadsDir = resolveUploadsDir(config.get<string>('UPLOAD_DEST'));
  }

  /** 404 do encarte inexistente ou excluído antes de ler a imagem; 422 da imagem que não serve; grava o arquivo e a coluna. */
  async save(documentId: string, file: Parameters<typeof encodeThumbnail>[0]) {
    if (!(await this.documents.existsBy({ id: documentId }))) throw flyerProNotFound();
    const jpeg = await encodeThumbnail(file);
    const absolute = path.join(this.uploadsDir, thumbnailRelativePath(documentId));
    await writeFileAtomic(absolute, (temp) => fs.writeFile(temp, jpeg));
    const thumbnailUrl = thumbnailUrlOf(documentId, Date.now());
    const { affected } = await this.documents
      .createQueryBuilder()
      .update(FlyerProDocument)
      .set({ thumbnailUrl })
      .where('id = :id AND "deletedAt" IS NULL', { id: documentId })
      .execute();
    if (!affected) throw flyerProNotFound(); // excluído entre a conferência e a gravação
    return { thumbnailUrl };
  }
}
