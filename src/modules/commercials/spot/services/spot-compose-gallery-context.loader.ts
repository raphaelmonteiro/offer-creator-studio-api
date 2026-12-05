import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { composeBlocksOf } from '../domain/spot-compose-blocks-of';
import type { SpotComposeDescriptor } from '../domain/spot-compose-descriptor';
import type { SpotComposeRuleContext } from '../domain/spot-compose-rule-context';
import { galleryImageUrls } from './spot-gallery-urls';
import type { SpotComposeContextLoader } from './spot-compose-tokens';

/**
 * Carregador da galeria (D-28 da 60): a única consulta das fotos dos cards da requisição. `galleryUrls` tem uma chave por
 * `galleryImageId` distinto dos cards de todos os blocos de ofertas (visíveis e escondidos) que ainda existe na galeria;
 * a foto que sumiu fica sem chave, e a checagem de referência e a resposta do rascunho leem este mesmo mapa.
 */
@Injectable()
export class SpotComposeGalleryContextLoader implements SpotComposeContextLoader {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async load(ctx: {
    userId: string;
    document: SpotComposeDescriptor;
  }): Promise<Pick<SpotComposeRuleContext, 'galleryUrls'>> {
    const ids = composeBlocksOf(ctx.document, 'offers').flatMap((block) =>
      block.cards.map((card) => card.galleryImageId),
    );
    return { galleryUrls: await galleryImageUrls(this.dataSource, [...new Set(ids)]) };
  }
}
