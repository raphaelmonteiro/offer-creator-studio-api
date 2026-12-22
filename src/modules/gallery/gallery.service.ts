import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, DataSource, Repository, SelectQueryBuilder } from 'typeorm';
import { GalleryImage } from './entities/gallery-image.entity';
import { GalleryFolder } from './entities/gallery-folder.entity';
import { QueryGalleryDto } from './dto/query-gallery.dto';
import { UploadsService } from '../uploads/uploads.service';
import { paginate, PaginationResult } from '../../common/utils/pagination.util';
import { DeleteManyDto } from './dto/delete-many.dto';
import { MoveImagesDto } from './dto/move-images.dto';
import { CreateFolderDto } from './dto/create-folder.dto';
import { UpdateFolderDto } from './dto/update-folder.dto';
import { UpdateImageDto } from './dto/update-image.dto';
import { ClientPreferredImagesService } from './client-preferred-images.service';

interface EmbeddingTrigger {
  embedAndStoreForImage: (
    imageId: string,
    filename: string,
    folderName?: string | null,
  ) => Promise<boolean>;
  setMetadataStatus?: (imageId: string, status: 'pending' | 'ready' | 'failed') => Promise<void>;
  /** Devolve o metadata efetivamente gravado (com o bloco EAN preservado). */
  saveImageMetadata?: (imageId: string, metadata: unknown) => Promise<unknown>;
  embedAndStoreMetadataForImage?: (imageId: string, metadata: unknown) => Promise<boolean>;
}

interface MetadataExtractor {
  isEnabled: () => boolean;
  extractFromImage: (url: string) => Promise<unknown>;
}

/** Imagem da galeria com as marcações de cliente anexadas (Feature 13). */
export type GalleryImageWithClients = GalleryImage & {
  clients: Array<{ id: string; name: string }>;
};

@Injectable()
export class GalleryService implements OnModuleInit {
  private readonly logger = new Logger(GalleryService.name);
  private readonly fuzzySearchThreshold = 0.25;

  constructor(
    @InjectRepository(GalleryImage)
    private readonly imagesRepository: Repository<GalleryImage>,
    @InjectRepository(GalleryFolder)
    private readonly foldersRepository: Repository<GalleryFolder>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly uploadsService: UploadsService,
    private readonly moduleRef: ModuleRef,
    private readonly clientPreferredImages: ClientPreferredImagesService,
  ) {}

  async onModuleInit(): Promise<void> {
    try {
      await this.dataSource.query('CREATE EXTENSION IF NOT EXISTS unaccent');
      await this.dataSource.query('CREATE EXTENSION IF NOT EXISTS pg_trgm');
    } catch (error) {
      this.logger.warn(`Falha ao preparar busca tolerante da galeria: ${(error as Error).message}`);
    }

    try {
      await this.dataSource.query(`
        CREATE TABLE IF NOT EXISTS gallery_folders (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          name varchar NOT NULL,
          color varchar,
          "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
          "updatedAt" TIMESTAMP NOT NULL DEFAULT now()
        )
      `);
      await this.dataSource.query(`
        CREATE TABLE IF NOT EXISTS gallery_images (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          filename varchar NOT NULL,
          url varchar NOT NULL,
          "thumbnailUrl" varchar,
          "mimeType" varchar NOT NULL,
          size bigint NOT NULL,
          "folderId" uuid REFERENCES gallery_folders(id) ON DELETE SET NULL,
          "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
          "updatedAt" TIMESTAMP NOT NULL DEFAULT now()
        )
      `);
      // A medida da foto (change 71): fora da entidade, para não sair nas respostas da Galeria.
      await this.dataSource.query(
        'ALTER TABLE gallery_images ADD COLUMN IF NOT EXISTS measure jsonb',
      );
    } catch (error) {
      this.logger.error(`Falha ao garantir schema da galeria: ${(error as Error).message}`);
    }
  }

  private triggerEmbedding(image: GalleryImage): void {
    void (async () => {
      try {
        const embedder = this.moduleRef.get<EmbeddingTrigger>('GalleryEmbeddingService', {
          strict: false,
        });
        if (!embedder) return;
        let folderName: string | null = null;
        if (image.folderId) {
          const folder = await this.foldersRepository.findOne({
            where: { id: image.folderId },
            select: ['name'],
          });
          folderName = folder?.name ?? null;
        }
        await embedder.embedAndStoreForImage(image.id, image.filename, folderName);
      } catch (error) {
        this.logger.warn(
          `Falha ao gerar embedding para imagem ${image.id}: ${(error as Error).message}`,
        );
      }
    })();
  }

  private triggerMetadata(image: GalleryImage): void {
    void (async () => {
      let embedder: EmbeddingTrigger | null = null;
      try {
        embedder = this.moduleRef.get<EmbeddingTrigger>('GalleryEmbeddingService', {
          strict: false,
        });
      } catch {
        embedder = null;
      }

      let extractor: MetadataExtractor | null = null;
      try {
        extractor = this.moduleRef.get<MetadataExtractor>('ImageMetadataService', {
          strict: false,
        });
      } catch {
        extractor = null;
      }

      if (!extractor || !extractor.isEnabled()) {
        return;
      }

      try {
        await embedder?.setMetadataStatus?.(image.id, 'pending');
        const metadata = await extractor.extractFromImage(image.url);
        if (!metadata) {
          await embedder?.setMetadataStatus?.(image.id, 'failed');
          return;
        }
        const saved = (await embedder?.saveImageMetadata?.(image.id, metadata)) ?? metadata;
        await embedder?.embedAndStoreMetadataForImage?.(image.id, saved);
      } catch (error) {
        this.logger.warn(
          `Falha ao extrair metadata da imagem ${image.id}: ${(error as Error).message}`,
        );
        try {
          await embedder?.setMetadataStatus?.(image.id, 'failed');
        } catch {
          /* swallow */
        }
      }
    })();
  }

  private getFilenameExtension(filename: string): string {
    const match = filename.match(/(\.[a-z0-9]+)$/i);
    return match ? match[1] : '';
  }

  private buildFilenameWithPreservedExtension(
    currentFilename: string,
    nextFilename: string,
  ): string {
    const extension = this.getFilenameExtension(currentFilename);
    const trimmed = nextFilename.trim();

    if (!trimmed) {
      throw new BadRequestException({
        code: 'INVALID_GALLERY_IMAGE_FILENAME',
        message: 'Nome da imagem é obrigatório',
      });
    }

    const inputExtension = this.getFilenameExtension(trimmed);
    if (inputExtension && inputExtension.toLowerCase() !== extension.toLowerCase()) {
      throw new BadRequestException({
        code: 'GALLERY_IMAGE_EXTENSION_CHANGE_NOT_ALLOWED',
        message: 'A extensão da imagem não pode ser alterada',
      });
    }

    const baseName = (inputExtension ? trimmed.slice(0, -inputExtension.length) : trimmed)
      .trim()
      .replace(/[\\/]/g, '-');

    if (!baseName) {
      throw new BadRequestException({
        code: 'INVALID_GALLERY_IMAGE_FILENAME',
        message: 'Nome da imagem é obrigatório',
      });
    }

    return `${baseName}${extension}`;
  }

  /** Filtros que não dependem da pasta nem da busca: cliente marcado, EAN e estado da leitura. */
  private applyTagFilters(
    qb: SelectQueryBuilder<GalleryImage>,
    { clientId, ean, metadataStatus }: QueryGalleryDto,
  ): void {
    // Feature 13 — filtro por marcação de cliente. Eixo independente da pasta:
    // usa EXISTS em vez de JOIN para não multiplicar linhas (uma imagem pode
    // estar marcada para vários clientes) nem interferir no ranking da busca.
    if (clientId === 'none') {
      qb.andWhere(
        'NOT EXISTS (SELECT 1 FROM client_preferred_images cpi WHERE cpi.image_id = image.id)',
      );
    } else if (clientId === 'any') {
      qb.andWhere(
        'EXISTS (SELECT 1 FROM client_preferred_images cpi WHERE cpi.image_id = image.id)',
      );
    } else if (clientId) {
      qb.andWhere(
        'EXISTS (SELECT 1 FROM client_preferred_images cpi WHERE cpi.image_id = image.id AND cpi.client_id = :clientId)',
        { clientId },
      );
    }

    if (ean) {
      qb.andWhere(`image.metadata->>'ean' IS ${ean === 'with' ? 'NOT NULL' : 'NULL'}`);
    }
    if (metadataStatus) {
      qb.andWhere('image.metadataStatus = :metadataStatus', { metadataStatus });
    }
  }

  async listImages(query: QueryGalleryDto): Promise<PaginationResult<GalleryImageWithClients>> {
    const { page = 1, limit = 20, search, folderId } = query;
    const skip = (page - 1) * limit;

    const qb = this.imagesRepository.createQueryBuilder('image');

    const normalizedSearch = search?.trim();
    if (normalizedSearch) {
      const searchableFilename = 'unaccent(lower(image.filename))';
      const searchableQuery = 'unaccent(lower(:search))';
      qb.andWhere(
        new Brackets((where) => {
          where
            .where(`${searchableFilename} LIKE '%' || ${searchableQuery} || '%'`)
            .orWhere(
              `similarity(${searchableFilename}, ${searchableQuery}) >= :fuzzySearchThreshold`,
            );
        }),
      )
        .addSelect(
          `CASE
            WHEN ${searchableFilename} LIKE '%' || ${searchableQuery} || '%' THEN 0
            ELSE 1
          END`,
          'gallery_search_rank',
        )
        .addSelect(
          `similarity(${searchableFilename}, ${searchableQuery})`,
          'gallery_search_similarity',
        )
        .setParameter('search', normalizedSearch)
        .setParameter('fuzzySearchThreshold', this.fuzzySearchThreshold);
    }

    if (folderId === 'none') {
      qb.andWhere('image.folderId IS NULL');
    } else if (folderId) {
      qb.andWhere('image.folderId = :folderId', { folderId });
    }

    this.applyTagFilters(qb, query);

    if (normalizedSearch) {
      qb.orderBy('gallery_search_rank', 'ASC')
        .addOrderBy('gallery_search_similarity', 'DESC')
        .addOrderBy('image.createdAt', 'DESC');
    } else {
      qb.orderBy('image.createdAt', 'DESC');
    }

    qb.skip(skip).take(limit);

    const [items, total] = await qb.getManyAndCount();

    // Anexa as marcações de cliente em UMA query sobre a página atual (evita N+1).
    const clientsByImage = await this.clientPreferredImages.listClientsForImages(
      items.map((image) => image.id),
    );
    const withClients: GalleryImageWithClients[] = items.map((image) => ({
      ...image,
      clients: clientsByImage.get(image.id) ?? [],
    }));

    return paginate(withClients, total, { page, limit });
  }

  async registerImage(params: {
    filename: string;
    url: string;
    mimeType: string;
    size: number;
  }): Promise<GalleryImage> {
    const image = this.imagesRepository.create({
      filename: params.filename,
      url: params.url,
      thumbnailUrl: params.url,
      mimeType: params.mimeType,
      size: params.size,
      folderId: null,
    });
    const saved = await this.imagesRepository.save(image);
    this.triggerEmbedding(saved);
    this.triggerMetadata(saved);
    return saved;
  }

  /**
   * Registra uma imagem que já chega com metadata pronto (ex.: foto do
   * catálogo DotCompany, montada a partir dos dados do catálogo). Diferente de
   * `registerImage`, NÃO dispara a extração de metadata por visão — só os
   * embeddings de texto e de metadata que o casamento card→imagem usa.
   *
   * Uma foto DotCompany "exata" por EAN é garantida pelo índice único parcial
   * `UQ_gallery_images_dotcompany_ean`: se já existir, devolve a existente com
   * `created: false`.
   */
  async registerImportedImage(params: {
    filename: string;
    url: string;
    mimeType: string;
    size: number;
    metadata: Record<string, unknown> & { ean?: string | null };
    folderName?: string | null;
  }): Promise<{ image: GalleryImage; created: boolean }> {
    const folderId = params.folderName ? await this.ensureFolder(params.folderName) : null;

    const inserted: Array<{ id: string }> = await this.dataSource.query(
      `INSERT INTO gallery_images
         (filename, url, "thumbnailUrl", "mimeType", size, "folderId", metadata, metadata_status)
       VALUES ($1, $2, $2, $3, $4, $5, $6::jsonb, 'ready')
       ON CONFLICT ((metadata->>'ean'))
         WHERE metadata->>'eanSource' = 'dotcompany' AND metadata->>'eanVerifiedBy' = 'exact'
         DO NOTHING
       RETURNING id`,
      [
        params.filename,
        params.url,
        params.mimeType,
        params.size,
        folderId,
        JSON.stringify(params.metadata),
      ],
    );

    let id = inserted[0]?.id ?? null;
    const created = Boolean(id);
    if (!id) {
      const [existing]: Array<{ id: string }> = await this.dataSource.query(
        `SELECT id FROM gallery_images
          WHERE metadata->>'ean' = $1
            AND metadata->>'eanSource' = 'dotcompany' AND metadata->>'eanVerifiedBy' = 'exact'
          LIMIT 1`,
        [params.metadata.ean ?? null],
      );
      id = existing?.id ?? null;
    }
    if (!id) throw new Error('Falha ao registrar imagem importada na galeria.');

    const image = await this.imagesRepository.findOneOrFail({ where: { id } });
    if (created) {
      this.triggerEmbedding(image);
      this.triggerMetadataEmbedding(image.id, params.metadata);
    }
    return { image, created };
  }

  private folderLocks = new Map<string, Promise<string>>();

  /** Id da pasta com esse nome, criada se não existir (sem duplicar em chamadas paralelas). */
  async ensureFolder(name: string): Promise<string> {
    const pending = this.folderLocks.get(name);
    if (pending) return pending;
    const work = (async () => {
      const found = await this.foldersRepository.findOne({ where: { name } });
      if (found) return found.id;
      const saved = await this.foldersRepository.save(
        this.foldersRepository.create({ name, color: null }),
      );
      return saved.id;
    })();
    this.folderLocks.set(name, work);
    try {
      return await work;
    } finally {
      this.folderLocks.delete(name);
    }
  }

  private triggerMetadataEmbedding(imageId: string, metadata: unknown): void {
    void (async () => {
      try {
        const embedder = this.moduleRef.get<EmbeddingTrigger>('GalleryEmbeddingService', {
          strict: false,
        });
        await embedder?.embedAndStoreMetadataForImage?.(imageId, metadata);
      } catch (error) {
        this.logger.warn(
          `Falha ao gerar embedding de metadata da imagem ${imageId}: ${(error as Error).message}`,
        );
      }
    })();
  }

  async uploadImages(
    files: Express.Multer.File[],
    folderId?: string | null,
  ): Promise<GalleryImage[]> {
    const images: GalleryImage[] = [];

    for (const file of files) {
      const uploaded = await this.uploadsService.uploadFile(file, 'gallery');

      const image = this.imagesRepository.create({
        filename: uploaded.filename,
        url: uploaded.url,
        thumbnailUrl: uploaded.url, // por enquanto usar mesma URL
        mimeType: uploaded.mimeType,
        size: uploaded.size,
        folderId: folderId || null,
      });

      const saved = await this.imagesRepository.save(image);
      this.triggerEmbedding(saved);
      this.triggerMetadata(saved);
      images.push(saved);
    }

    return images;
  }

  async deleteImage(id: string): Promise<void> {
    const image = await this.imagesRepository.findOne({ where: { id } });
    if (!image) {
      throw new NotFoundException({
        code: 'GALLERY_IMAGE_NOT_FOUND',
        message: 'Imagem não encontrada',
      });
    }

    await this.imagesRepository.remove(image);
  }

  async updateImage(id: string, dto: UpdateImageDto): Promise<GalleryImage> {
    const image = await this.imagesRepository.findOne({ where: { id } });
    if (!image) {
      throw new NotFoundException({
        code: 'GALLERY_IMAGE_NOT_FOUND',
        message: 'Imagem não encontrada',
      });
    }

    const nextFilename = this.buildFilenameWithPreservedExtension(image.filename, dto.filename);

    image.filename = nextFilename;
    const saved = await this.imagesRepository.save(image);
    this.triggerEmbedding(saved);
    this.triggerMetadata(saved);

    return saved;
  }

  async deleteMany(dto: DeleteManyDto): Promise<{ success: boolean; deleted: number }> {
    const result = await this.imagesRepository.delete(dto.ids);
    return {
      success: true,
      deleted: result.affected || 0,
    };
  }

  async moveImages(dto: MoveImagesDto): Promise<{ success: boolean; moved: number }> {
    const { imageIds, folderId } = dto;
    await this.imagesRepository
      .createQueryBuilder()
      .update(GalleryImage)
      .set({ folderId: folderId || null })
      .where('id IN (:...ids)', { ids: imageIds })
      .execute();

    return {
      success: true,
      moved: imageIds.length,
    };
  }

  async listFolders(): Promise<Array<GalleryFolder & { imageCount: number }>> {
    const folders = await this.foldersRepository.find();

    const counts = await this.imagesRepository
      .createQueryBuilder('image')
      .select('image.folderId', 'folderId')
      .addSelect('COUNT(*)', 'count')
      .groupBy('image.folderId')
      .getRawMany<{ folderId: string | null; count: string }>();

    const map = new Map<string, number>();
    counts.forEach((row) => {
      if (row.folderId) {
        map.set(row.folderId, parseInt(row.count, 10));
      }
    });

    return folders.map((folder) => ({
      ...folder,
      imageCount: map.get(folder.id) || 0,
    }));
  }

  async createFolder(dto: CreateFolderDto): Promise<GalleryFolder & { imageCount: number }> {
    const folder = this.foldersRepository.create({
      name: dto.name,
      color: dto.color || null,
    });
    const saved = await this.foldersRepository.save(folder);
    return { ...saved, imageCount: 0 };
  }

  async updateFolder(
    id: string,
    dto: UpdateFolderDto,
  ): Promise<GalleryFolder & { imageCount: number }> {
    const folder = await this.foldersRepository.findOne({ where: { id } });
    if (!folder) {
      throw new NotFoundException({
        code: 'GALLERY_FOLDER_NOT_FOUND',
        message: 'Pasta não encontrada',
      });
    }

    Object.assign(folder, {
      name: dto.name ?? folder.name,
      color: dto.color ?? folder.color,
    });

    const saved = await this.foldersRepository.save(folder);

    const imageCount = await this.imagesRepository.count({
      where: { folderId: saved.id },
    });

    return { ...saved, imageCount };
  }

  async deleteFolder(id: string): Promise<{ success: boolean }> {
    const folder = await this.foldersRepository.findOne({ where: { id } });
    if (!folder) {
      throw new NotFoundException({
        code: 'GALLERY_FOLDER_NOT_FOUND',
        message: 'Pasta não encontrada',
      });
    }

    // Mover imagens para raiz (folderId = null)
    await this.imagesRepository
      .createQueryBuilder()
      .update(GalleryImage)
      .set({ folderId: null })
      .where('folderId = :id', { id })
      .execute();

    await this.foldersRepository.remove(folder);

    return { success: true };
  }
}
