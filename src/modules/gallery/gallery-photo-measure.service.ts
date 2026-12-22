import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type { ProductBox } from '../../shared/image/product-box';

/** A foto da Galeria com o que a medida precisa; a quantidade e a embalagem vêm dos metadados, como estão agora. */
export interface GalleryPhotoRecord {
  id: string;
  url: string;
  quantity: { value?: number | null; unit?: string | null } | null;
  packageType: string | null;
  /** A caixa e o fundo já medidos; `null` enquanto ninguém mediu. */
  measure: ProductBox | null;
}

/**
 * A medida guardada com a foto (coluna `gallery_images.measure`, change 71). A coluna fica fora da entidade
 * `GalleryImage`, para não sair nas respostas da Galeria.
 */
@Injectable()
export class GalleryPhotoMeasureService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /** As fotos dos ids pedidos; id que não está na Galeria fica de fora. */
  findMany(ids: string[]): Promise<GalleryPhotoRecord[]> {
    return this.dataSource.query(
      `SELECT id, url, metadata->'quantity' AS quantity, metadata->>'packageType' AS "packageType", measure
         FROM gallery_images
        WHERE id = ANY($1::uuid[])`,
      [ids],
    );
  }

  /**
   * Guarda a medida de quem ainda não tem e devolve a que ficou: em dois pedidos ao mesmo tempo vale a primeira. O
   * `updatedAt` da foto não muda.
   */
  async keep(id: string, measure: ProductBox): Promise<ProductBox> {
    const [rows] = await this.dataSource.query(
      `UPDATE gallery_images SET measure = COALESCE(measure, $2::jsonb) WHERE id = $1 RETURNING measure`,
      [id, JSON.stringify(measure)],
    );
    return rows[0]?.measure ?? measure;
  }
}
