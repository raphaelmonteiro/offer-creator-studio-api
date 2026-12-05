import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { CommercialsService } from '../../commercials.service';
import type { McCharacterKit } from '../../entities/mc-character-kit.entity';
import { composeBlocksOf } from '../domain/spot-compose-blocks-of';
import type { SpotComposedConfig } from '../domain/spot-compose-config';
import type { SpotComposeVideoRequest } from '../domain/spot-compose-video-body';
import { assertTierAndMode } from '../domain/spot-planner';
import type { McCharacterBibleVersion } from '../entities/mc-character-bible-version.entity';
import type { McSpotComposeDraft } from '../entities/mc-spot-compose-draft.entity';
import { SpotCharacterCoverageService } from './spot-character-coverage.service';
import { SpotClipProviderResolver } from './spot-clip-provider.resolver';
import { checkComposedArt } from './spot-composed-art-check';
import { bibleNotApproved, findOwnedBible, findOwnedKit } from './spot-lookup';

/** O personagem fixado pela peça (D-16): o kit do usuário, a versão da ficha que o bloco aponta e a origem do kit. */
export interface SpotComposePinnedCharacter {
  kit: McCharacterKit;
  bible: McCharacterBibleVersion;
  origin: 'mascot' | 'logo';
}

/**
 * As recusas da criação do vídeo que olham o mundo (D-16), nos dois trechos seguidos da ordem: render e arte, depois
 * ficha, qualidade, recorte e cobertura. Nenhuma grava nada nem chama o motor; as outras (revisão, hash, pendências e
 * teto) são conta do rascunho e ficam no serviço e em `spot-compose-video-gate.ts`.
 */
@Injectable()
export class SpotComposeVideoChecks {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly commercials: CommercialsService,
    private readonly coverage: SpotCharacterCoverageService,
    private readonly providers: SpotClipProviderResolver,
  ) {}

  /** O render do spot disponível (422 `RENDER_UNAVAILABLE`) e, depois, a forma de cada arquivo (400) e a coerência com o descritor (422). */
  async renderAndArt(draft: McSpotComposeDraft, request: SpotComposeVideoRequest): Promise<void> {
    await this.commercials.assertRenderAvailable('spot');
    await checkComposedArt(draft.document, { art: request.art, foreground: request.foreground });
  }

  /**
   * Ficha (`approved` ou `superseded` valem, `draft` e a que sumiu não: C-7), qualidade (o H3 Max sem adapter e o
   * Premium desligado são 422 `SPOT_TIER_UNAVAILABLE`), recorte e cobertura pela silhueta (61), nesta ordem.
   */
  async character(
    draft: McSpotComposeDraft,
    config: SpotComposedConfig,
  ): Promise<SpotComposePinnedCharacter> {
    const [block] = composeBlocksOf(draft.document, 'character');
    const kit = await findOwnedKit(this.dataSource, draft.userId, block.kitId);
    const bible = await findOwnedBible(
      this.dataSource,
      draft.userId,
      block.kitId,
      block.bibleVersion,
    );
    if (!kit || !bible || bible.status === 'draft') throw bibleNotApproved(block.kitId);
    const origin = kit.source === 'logo' ? 'logo' : 'mascot';
    const engine = assertTierAndMode({
      tier: draft.tier,
      origin,
      mode: 'over_art',
      engines: config.engines,
    });
    this.providers.resolve(engine.key);
    await this.coverage.assertUncovered(draft.userId, draft.document);
    return { kit, bible, origin };
  }
}
