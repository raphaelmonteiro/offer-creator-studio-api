import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { PaginationResult } from '../../common/utils/pagination.util';
import { ClientPreferredImagesService } from './client-preferred-images.service';
import {
  GalleryMetadataSlice,
  GalleryProductSummary,
  productSummaryOf,
} from './gallery-product-summary';

/** Contagens dos atalhos da Galeria de Produtos ("Sem EAN", "Preferidos do cliente"…). */
export interface GalleryCounts {
  total: number;
  withoutEan: number;
  withClients: number;
  pending: number;
  failed: number;
  withoutFolder: number;
}

/** Foto aberta na tela do produto: dados do arquivo, resumo e o `metadata` inteiro da leitura. */
export interface GalleryImageDetail {
  id: string;
  filename: string;
  url: string;
  thumbnailUrl: string | null;
  mimeType: string;
  size: number;
  folder: { id: string; name: string } | null;
  metadataStatus: string | null;
  metadata: Record<string, unknown> | null;
  clients: Array<{ id: string; name: string }>;
  product: GalleryProductSummary;
  createdAt: Date;
  updatedAt: Date;
}

interface DetailRow {
  id: string;
  filename: string;
  url: string;
  thumbnailUrl: string | null;
  mimeType: string;
  size: string | number;
  folderId: string | null;
  folderName: string | null;
  metadata: Record<string, unknown> | null;
  metadataStatus: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/** O que a lista não usa de `metadata` e só pesa na resposta da página. */
const LIST_METADATA_SQL = `metadata - 'warnings' - 'fieldConfidence' - 'aliases' - 'eanCandidates' - 'claims'`;

function sliceOfMetadata(metadata: Record<string, unknown> | null): GalleryMetadataSlice | null {
  if (!metadata) return null;
  const alternatives = Array.isArray(metadata.alternatives) ? metadata.alternatives : [];
  const first = (alternatives[0] ?? {}) as { brand?: unknown };
  const category = (metadata.category ?? {}) as { path?: unknown };
  return {
    title: metadata.title,
    brand: first.brand,
    quantity: metadata.quantity,
    packageType: metadata.packageType,
    ean: metadata.ean,
    eanStatus: metadata.eanStatus,
    categoryPath: category.path,
  };
}

@Injectable()
export class GalleryProductInfoService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly clientPreferredImages: ClientPreferredImagesService,
  ) {}

  /** Anexa o resumo do produto a cada foto da página, com uma query só sobre a página. */
  async attachProducts<T extends { id: string; filename: string }>(
    page: PaginationResult<T>,
  ): Promise<PaginationResult<T & { product: GalleryProductSummary }>> {
    const slices = await this.slicesFor(page.data.map((image) => image.id));
    return {
      ...page,
      data: page.data.map((image) => ({
        ...image,
        product: productSummaryOf(image.filename, slices.get(image.id) ?? null),
      })),
    };
  }

  async counts(): Promise<GalleryCounts> {
    const [row]: Array<GalleryCounts> = await this.dataSource.query(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE i.metadata->>'ean' IS NULL)::int AS "withoutEan",
              count(*) FILTER (WHERE EXISTS (
                SELECT 1 FROM client_preferred_images cpi WHERE cpi.image_id = i.id
              ))::int AS "withClients",
              count(*) FILTER (WHERE i.metadata_status = 'pending')::int AS pending,
              count(*) FILTER (WHERE i.metadata_status = 'failed')::int AS failed,
              count(*) FILTER (WHERE i."folderId" IS NULL)::int AS "withoutFolder"
         FROM gallery_images i`,
    );
    return row;
  }

  async detail(id: string): Promise<GalleryImageDetail> {
    const [row]: DetailRow[] = await this.dataSource.query(
      `SELECT i.id, i.filename, i.url, i."thumbnailUrl", i."mimeType", i.size,
              i."folderId", f.name AS "folderName", i.metadata,
              i.metadata_status AS "metadataStatus", i."createdAt", i."updatedAt"
         FROM gallery_images i
         LEFT JOIN gallery_folders f ON f.id = i."folderId"
        WHERE i.id = $1`,
      [id],
    );
    if (!row) {
      throw new NotFoundException({
        code: 'GALLERY_IMAGE_NOT_FOUND',
        message: 'Imagem não encontrada',
      });
    }
    const clients = await this.clientPreferredImages.listClientsForImages([id]);
    return {
      id: row.id,
      filename: row.filename,
      url: row.url,
      thumbnailUrl: row.thumbnailUrl,
      mimeType: row.mimeType,
      size: Number(row.size),
      folder: row.folderId ? { id: row.folderId, name: row.folderName ?? '' } : null,
      metadataStatus: row.metadataStatus,
      metadata: row.metadata,
      clients: clients.get(id) ?? [],
      product: productSummaryOf(row.filename, sliceOfMetadata(row.metadata)),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  private async slicesFor(ids: string[]): Promise<Map<string, GalleryMetadataSlice | null>> {
    const result = new Map<string, GalleryMetadataSlice | null>();
    if (ids.length === 0) return result;
    const rows: Array<{ id: string; metadata: Record<string, unknown> }> =
      await this.dataSource.query(
        `SELECT id, ${LIST_METADATA_SQL} AS metadata
           FROM gallery_images
          WHERE id = ANY($1::uuid[]) AND metadata IS NOT NULL`,
        [ids],
      );
    for (const row of rows) result.set(row.id, sliceOfMetadata(row.metadata));
    return result;
  }
}
