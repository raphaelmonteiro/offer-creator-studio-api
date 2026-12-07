import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import { promises as fs } from 'fs';
import { DataSource } from 'typeorm';
import { resolveUploadsDir } from '../../common/config/uploads-dir';
import { localUploadPath } from '../../common/utils/upload-path';
import { GalleryImage } from '../gallery/entities/gallery-image.entity';
import { GalleryService } from '../gallery/gallery.service';
import { BackgroundRemovalService } from './background-removal.service';

/** O nome da cópia sem fundo carrega o id da origem: é por ele que ela é reaproveitada sem pagar de novo. */
export const cutoutFilename = (sourceId: string): string => `sem-fundo-${sourceId}.png`;

const CUTOUT_PREFIX = 'sem-fundo-';
/** A cópia não herda o selo de "foto exata do catálogo", que é único por EAN. */
const NOT_INHERITED = ['eanSource', 'eanVerifiedBy'];

@Injectable()
export class GalleryCutoutService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly galleryService: GalleryService,
    private readonly backgroundRemoval: BackgroundRemovalService,
    private readonly config: ConfigService,
  ) {}

  /** A foto da Galeria sem o fundo, como foto nova da Galeria; a original não muda. */
  async cutout(id: string): Promise<GalleryImage> {
    const source = await this.find({ id });
    if (!source) {
      throw new NotFoundException({
        code: 'GALLERY_IMAGE_NOT_FOUND',
        message: 'Imagem não encontrada',
      });
    }
    if (source.filename.startsWith(CUTOUT_PREFIX)) return source;
    const done = await this.find({ filename: cutoutFilename(id) });
    return done ?? this.create(source);
  }

  private find(where: { id?: string; filename?: string }): Promise<GalleryImage | null> {
    return this.dataSource.getRepository(GalleryImage).findOne({ where });
  }

  private async create(source: GalleryImage): Promise<GalleryImage> {
    const buffer = await this.read(source.url);
    const { url } = await this.backgroundRemoval.removeBackground(
      {
        buffer,
        originalname: cutoutFilename(source.id),
        size: buffer.length,
        mimetype: source.mimeType,
      } as Express.Multer.File,
      'gallery',
    );
    const { image } = await this.galleryService.registerImportedImage({
      filename: cutoutFilename(source.id),
      url,
      mimeType: 'image/png',
      size: (await this.read(url)).length,
      metadata: await this.inheritedMetadata(source.id),
    });
    return image;
  }

  private async read(url: string): Promise<Buffer> {
    const uploadsDir = resolveUploadsDir(this.config.get<string>('UPLOAD_DEST'));
    const filePath = localUploadPath(uploadsDir, url);
    const buffer = filePath ? await fs.readFile(filePath).catch(() => null) : null;
    if (!buffer) {
      throw new BadRequestException({
        code: 'GALLERY_FILE_MISSING',
        message: 'O arquivo desta foto não foi encontrado no servidor.',
      });
    }
    return buffer;
  }

  private async inheritedMetadata(id: string): Promise<Record<string, unknown>> {
    const rows: Array<{ metadata: Record<string, unknown> | null }> = await this.dataSource.query(
      'SELECT metadata FROM gallery_images WHERE id = $1',
      [id],
    );
    const metadata = { ...rows[0]?.metadata };
    for (const key of NOT_INHERITED) delete metadata[key];
    return metadata;
  }
}
