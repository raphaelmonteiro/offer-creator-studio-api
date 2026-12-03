import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, IsNull } from 'typeorm';
import type { SpotComposedConfig } from '../domain/spot-compose-config';
import { composeErrorToHttp } from '../domain/spot-compose-errors';
import { SpotRuleError } from '../domain/spot-errors';
import type { SaveSpotComposeDraftDto } from '../dto/spot-compose-draft.dto';
import { McSpotComposeDraft } from '../entities/mc-spot-compose-draft.entity';
import { composeDraftState, type SpotComposeDraftState } from './spot-compose-draft-state';
import { parseComposeDocument, SpotComposeDraftService } from './spot-compose-draft.service';
import { SpotComposeEvaluationService } from './spot-compose-evaluation.service';
import { revisionConflict } from './spot-revision-conflict';

const converted = (spotId: string): SpotRuleError =>
  new SpotRuleError(
    'SPOT_COMPOSE_DRAFT_CONVERTED',
    'Este rascunho já virou vídeo e não muda mais.',
    { spotId },
  );

/**
 * `PUT .../drafts/:id` (design "Ordem de checagem no salvamento"): forma, dono, reenvio do `mutationId`, revisão,
 * rascunho convertido, regras e referências, e só então a gravação. A gravação é um `UPDATE` só, condicionado à revisão
 * que o operador leu e a `spotId` nulo: a corrida de duas abas perde nele, sem lock e sem escrever pela metade.
 */
@Injectable()
export class SpotComposeDraftSaveService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly drafts: SpotComposeDraftService,
    private readonly evaluation: SpotComposeEvaluationService,
  ) {}

  async save(
    userId: string,
    id: string,
    dto: SaveSpotComposeDraftDto,
    config: SpotComposedConfig,
  ): Promise<SpotComposeDraftState & { replayed: boolean }> {
    try {
      const document = parseComposeDocument(dto.document);
      const draft = await this.drafts.findOwned(userId, id);
      if (draft.lastMutationId === dto.mutationId) return this.replay(draft, config);
      this.assertWritable(draft, dto.expectedRevision);
      const loaded = await this.evaluation.assertValid({
        userId,
        draftId: id,
        document,
        saved: draft.document,
        config,
      });
      const next = this.nextOf(draft, dto, document);
      const won = await this.write(draft, next);
      if (!won) return await this.lost(userId, id, dto, config);
      return { ...composeDraftState(next, loaded, config), replayed: false };
    } catch (err) {
      throw composeErrorToHttp(err);
    }
  }

  private assertWritable(draft: McSpotComposeDraft, expectedRevision: number): void {
    if (draft.revision !== expectedRevision) throw revisionConflict(draft.revision);
    if (draft.spotId) throw converted(draft.spotId);
  }

  private async replay(
    draft: McSpotComposeDraft,
    config: SpotComposedConfig,
  ): Promise<SpotComposeDraftState & { replayed: true }> {
    return { ...(await this.drafts.stateOf(draft, config)), replayed: true };
  }

  /** O rascunho como fica depois do salvamento: o que o corpo trouxe, revisão +1 e a hora do salvamento. */
  private nextOf(
    draft: McSpotComposeDraft,
    dto: SaveSpotComposeDraftDto,
    document: McSpotComposeDraft['document'],
  ): McSpotComposeDraft {
    return Object.assign(new McSpotComposeDraft(), draft, {
      title: dto.title.trim(),
      tier: dto.tier,
      preset: dto.preset,
      format: document.format,
      document,
      revision: draft.revision + 1,
      lastMutationId: dto.mutationId,
      updatedAt: new Date(),
    });
  }

  private async write(draft: McSpotComposeDraft, next: McSpotComposeDraft): Promise<boolean> {
    const result = await this.dataSource.getRepository(McSpotComposeDraft).update(
      { id: draft.id, userId: draft.userId, revision: draft.revision, spotId: IsNull() },
      {
        title: next.title,
        tier: next.tier,
        preset: next.preset,
        format: next.format,
        document: next.document,
        revision: next.revision,
        lastMutationId: next.lastMutationId,
        updatedAt: next.updatedAt,
      },
    );
    return (result.affected ?? 0) === 1;
  }

  /** A gravação perdeu a corrida: relê e responde como se a outra aba tivesse chegado antes (reenvio, convertido ou 409). */
  private async lost(
    userId: string,
    id: string,
    dto: SaveSpotComposeDraftDto,
    config: SpotComposedConfig,
  ): Promise<SpotComposeDraftState & { replayed: true }> {
    const current = await this.drafts.findOwned(userId, id);
    if (current.lastMutationId === dto.mutationId) return this.replay(current, config);
    this.assertWritable(current, dto.expectedRevision);
    throw revisionConflict(current.revision);
  }
}
