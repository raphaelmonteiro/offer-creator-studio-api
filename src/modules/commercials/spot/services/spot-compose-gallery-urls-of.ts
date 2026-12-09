import { DataSource } from 'typeorm';
import { composeGalleryRefsOf } from '../domain/spot-compose-gallery-refs-of';
import type { SpotComposeDescriptor } from '../domain/spot-compose-descriptor';
import { galleryImageUrls } from './spot-gallery-urls';

/**
 * O `url` de cada foto da galeria que o descritor usa e que ainda está lá, por id: os ids distintos dos cards, das
 * imagens do cabeçalho e do rodapé e do fundo importado (blocos visíveis e escondidos), numa consulta só. A foto que sumiu fica sem chave. É a conta
 * do carregador do rascunho (60, D-28) e da vista do spot composto (62, D-31).
 */
export async function composeGalleryUrlsOf(
  dataSource: DataSource,
  descriptor: SpotComposeDescriptor,
): Promise<Map<string, string>> {
  const ids = composeGalleryRefsOf(descriptor).map((ref) => ref.imageId);
  return galleryImageUrls(dataSource, [...new Set(ids)]);
}
