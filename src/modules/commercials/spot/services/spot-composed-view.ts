import { DataSource } from 'typeorm';
import { composeBlocksOf } from '../domain/spot-compose-blocks-of';
import type { SpotComposeDescriptor } from '../domain/spot-compose-descriptor';
import type { SpotComposedArt } from '../domain/spot-composed-art';
import { McSpotComposeBackground } from '../entities/mc-spot-compose-background.entity';
import { findOwnedDraft } from './spot-compose-draft-find';
import { composeGalleryUrlsOf } from './spot-compose-gallery-urls-of';

/** `art.composed` da vista do spot composto (design, "Vista do spot composto"): sem ids de asset e sem `descriptorHash`. */
export interface SpotComposedView {
  draftId: string;
  /** O rascunho do mesmo usuário ainda existe: o `GET /drafts/:id` responderia 200. */
  draftAvailable: boolean;
  /** O descritor congelado da versão. */
  descriptor: SpotComposeDescriptor;
  /** Fora de `descriptor`: o `url` da foto de cada card do descritor congelado, por `galleryImageId` (a que saiu da galeria não tem chave). */
  galleryImageUrls: Record<string, string>;
  flatUrl: string;
  /** A imagem da geração `ready` em uso (`fill.imageId`) do rascunho; `null` com cor ou degradê, ou com o rascunho apagado. */
  backgroundUrl: string | null;
  estimate: SpotComposedArt['estimate'];
}

/** O fundo gerado em uso do descritor: o id da geração, ou `null` com cor ou degradê. */
function backgroundInUse(descriptor: SpotComposeDescriptor): string | null {
  const [background] = composeBlocksOf(descriptor, 'background');
  return background?.fill.kind === 'ai' ? background.fill.imageId : null;
}

/**
 * Monta `art.composed` da vista do spot de `ownerId`. As gerações saem com o rascunho (58 D-11), então rascunho apagado
 * (ou de outro usuário) dá `draftAvailable: false` e `backgroundUrl: null`. As fotos dos cards saem de uma consulta da
 * galeria (D-31): `galleryImageUrls` não depende do rascunho.
 */
export async function composedArtView(
  dataSource: DataSource,
  ownerId: string,
  composed: SpotComposedArt,
  flatUrl: string,
): Promise<SpotComposedView> {
  const draft = await findOwnedDraft(dataSource, ownerId, composed.draftId);
  const imageId = backgroundInUse(composed.descriptor);
  const generation =
    draft && imageId
      ? await dataSource
          .getRepository(McSpotComposeBackground)
          .findOneBy({ id: imageId, draftId: draft.id, userId: ownerId, status: 'ready' })
      : null;
  return {
    draftId: composed.draftId,
    draftAvailable: draft !== null,
    descriptor: composed.descriptor,
    galleryImageUrls: Object.fromEntries(
      await composeGalleryUrlsOf(dataSource, composed.descriptor),
    ),
    flatUrl,
    backgroundUrl: generation?.imageUrl ?? null,
    estimate: composed.estimate,
  };
}
