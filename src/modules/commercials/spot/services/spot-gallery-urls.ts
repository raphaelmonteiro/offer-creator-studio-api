import { DataSource, In } from 'typeorm';
import { GalleryImage } from '../../../gallery/entities/gallery-image.entity';

/** A URL de cada foto da galeria que existe, por id (a galeria não tem dono por usuário, D62: "existe" é a checagem). */
export async function galleryImageUrls(
  dataSource: DataSource,
  ids: string[],
): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await dataSource.getRepository(GalleryImage).findBy({ id: In(ids) });
  return new Map(rows.map((row) => [row.id, row.url]));
}
