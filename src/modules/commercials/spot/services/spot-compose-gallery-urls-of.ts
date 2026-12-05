import { DataSource } from 'typeorm';
import { composeBlocksOf } from '../domain/spot-compose-blocks-of';
import type { SpotComposeDescriptor } from '../domain/spot-compose-descriptor';
import { galleryImageUrls } from './spot-gallery-urls';

/**
 * O `url` de cada foto dos cards do descritor que ainda está na galeria, por `galleryImageId`: os ids distintos dos cards
 * de todos os blocos de ofertas (visíveis e escondidos), numa consulta só. A foto que sumiu fica sem chave. É a conta
 * do carregador do rascunho (60, D-28) e da vista do spot composto (62, D-31).
 */
export async function composeGalleryUrlsOf(
  dataSource: DataSource,
  descriptor: SpotComposeDescriptor,
): Promise<Map<string, string>> {
  const ids = composeBlocksOf(descriptor, 'offers').flatMap((block) =>
    block.cards.map((card) => card.galleryImageId),
  );
  return galleryImageUrls(dataSource, [...new Set(ids)]);
}
