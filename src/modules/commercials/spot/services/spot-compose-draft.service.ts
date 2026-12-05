import { BadRequestException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, IsNull } from 'typeorm';
import type { SpotComposedConfig } from '../domain/spot-compose-config';
import type { SpotComposeDescriptor } from '../domain/spot-compose-descriptor';
import { composeErrorToHttp, composeInvalid } from '../domain/spot-compose-errors';
import { composeIssuesOf } from '../domain/spot-compose-issue-rules';
import {
  newComposeDescriptor,
  SPOT_COMPOSE_DEFAULT_PRESET,
  SPOT_COMPOSE_DEFAULT_TIER,
  SPOT_COMPOSE_DEFAULT_TITLE,
} from '../domain/spot-compose-new-piece';
import { normalizeComposeDescriptor } from '../domain/spot-compose-normalize';
import { assertComposeStructure } from '../domain/spot-compose-structure';
import { isUniqueViolation } from '../domain/spot-errors';
import {
  CreateSpotComposeDraftDto,
  ListSpotComposeDraftsQueryDto,
  ValidateSpotComposeDto,
} from '../dto/spot-compose-draft.dto';
import { McSpotComposeDraft } from '../entities/mc-spot-compose-draft.entity';
import type { SpotTier } from '../entities/mc-spot.entity';
import { findOwnedDraft } from './spot-compose-draft-find';
import { composeDraftState, type SpotComposeDraftState } from './spot-compose-draft-state';
import { SpotComposeEvaluationService } from './spot-compose-evaluation.service';
import {
  SPOT_COMPOSE_DRAFT_AFTER_DELETE,
  SpotComposeDraftAfterDelete,
} from './spot-compose-tokens';

export interface SpotComposeDraftListItem {
  id: string;
  title: string;
  format: McSpotComposeDraft['format'];
  savedAt: Date;
  canCreate: boolean;
}

export const spotComposeDraftNotFound = (): NotFoundException =>
  new NotFoundException({
    code: 'SPOT_COMPOSE_DRAFT_NOT_FOUND',
    message: 'Rascunho não encontrado',
  });

/**
 * Criar, ler, listar e apagar o rascunho do modo "Compor a peça". Rascunho de outro usuário responde igual a inexistente
 * (404). A qualidade e o gesto são gravados sem conferir a disponibilidade (D-22): quem avisa é a pendência.
 */
@Injectable()
export class SpotComposeDraftService {
  private readonly logger = new Logger(SpotComposeDraftService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly evaluation: SpotComposeEvaluationService,
    @Inject(SPOT_COMPOSE_DRAFT_AFTER_DELETE)
    private readonly afterDelete: SpotComposeDraftAfterDelete[],
  ) {}

  /** O rascunho do usuário, ou 404 `SPOT_COMPOSE_DRAFT_NOT_FOUND`. */
  async findOwned(userId: string, id: string): Promise<McSpotComposeDraft> {
    const draft = await findOwnedDraft(this.dataSource, userId, id);
    if (!draft) throw spotComposeDraftNotFound();
    return draft;
  }

  /** As pendências do rascunho como estão agora: carga do contexto e referências, sem recusar (as que faltam viram `..._GONE`). */
  async stateOf(
    draft: McSpotComposeDraft,
    config: SpotComposedConfig,
  ): Promise<SpotComposeDraftState> {
    const { loaded, missingRefs } = await this.evaluation.inspect({
      userId: draft.userId,
      draftId: draft.id,
      document: draft.document,
      saved: draft.document,
      config,
    });
    return composeDraftState(draft, loaded, config, missingRefs);
  }

  /**
   * Cria o rascunho, idempotente por `creationKey` (`created: false` devolve o que já existia). Sem `document` nasce a
   * peça nova da D-13; com `document`, passa pela estrutura (400), pelas regras (422) e pelas referências (404).
   */
  async create(
    userId: string,
    dto: CreateSpotComposeDraftDto,
    config: SpotComposedConfig,
  ): Promise<{ state: SpotComposeDraftState; created: boolean }> {
    try {
      // o pipe global devolve o corpo `{}` sem validar: sem a chave, `findOneBy` ignoraria o `undefined` e acharia outro
      // rascunho; a recusa é a mesma 400 `BAD_REQUEST` que o pipe dá ao corpo não vazio sem a chave
      if (!dto.creationKey) throw new BadRequestException(['creationKey must be a UUID']);
      const document = dto.document ? parseComposeDocument(dto.document) : newComposeDescriptor();
      const existing = await this.findByKey(userId, dto.creationKey);
      if (existing) return { state: await this.stateOf(existing, config), created: false };
      const loaded = await this.evaluation.assertValid({
        userId,
        draftId: null,
        document,
        saved: null,
        config,
      });
      const draft = await this.insert(userId, dto, document);
      if (!draft.created) return { state: await this.stateOf(draft.row, config), created: false };
      return { state: composeDraftState(draft.row, loaded, config), created: true };
    } catch (err) {
      throw composeErrorToHttp(err);
    }
  }

  /**
   * `POST /validate`: as pendências do descritor sem gravar nada. O corpo não traz a qualidade nem o gesto, então vale o
   * padrão da criação (PV-9); com `draftId: null`, o excesso de fundos gerados é qualquer um.
   */
  async validate(
    userId: string,
    dto: ValidateSpotComposeDto,
    config: SpotComposedConfig,
  ): Promise<
    { document: SpotComposeDescriptor; tier: SpotTier } & ReturnType<typeof composeIssuesOf>
  > {
    try {
      const document = parseComposeDocument(dto.document);
      const loaded = await this.evaluation.assertValid({
        userId,
        draftId: null,
        document,
        saved: null,
        config,
      });
      const tier = SPOT_COMPOSE_DEFAULT_TIER;
      const result = composeIssuesOf({
        ...loaded,
        document,
        tier,
        preset: SPOT_COMPOSE_DEFAULT_PRESET,
        config,
        missingRefs: [],
      });
      return { document, tier, ...result };
    } catch (err) {
      throw composeErrorToHttp(err);
    }
  }

  async get(
    userId: string,
    id: string,
    config: SpotComposedConfig,
  ): Promise<SpotComposeDraftState> {
    return this.stateOf(await this.findOwned(userId, id), config);
  }

  /** Só os do usuário que ainda não viraram vídeo, do último salvamento para o primeiro; `canCreate` recalculado. */
  async list(
    userId: string,
    query: ListSpotComposeDraftsQueryDto,
    config: SpotComposedConfig,
  ): Promise<{ items: SpotComposeDraftListItem[]; total: number; page: number; limit: number }> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const [rows, total] = await this.dataSource.getRepository(McSpotComposeDraft).findAndCount({
      where: { userId, spotId: IsNull() },
      order: { updatedAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    const items = await Promise.all(
      rows.map(async (row) => ({
        id: row.id,
        title: row.title,
        format: row.format,
        savedAt: row.updatedAt,
        canCreate: (await this.stateOf(row, config)).canCreate,
      })),
    );
    return { items, total, page, limit };
  }

  /** Apaga a linha numa transação; depois do commit chama os provedores, e uma falha deles só vai para o log. */
  async remove(userId: string, id: string): Promise<{ id: string }> {
    await this.findOwned(userId, id);
    await this.dataSource.transaction((manager) =>
      manager.delete(McSpotComposeDraft, { id, userId }),
    );
    for (const provider of this.afterDelete) {
      try {
        await provider.afterDelete(id);
      } catch (err) {
        this.logger.warn(
          `Falha ao limpar o rascunho ${id} depois de apagar: ${(err as Error).message}`,
        );
      }
    }
    return { id };
  }

  private findByKey(userId: string, creationKey: string): Promise<McSpotComposeDraft | null> {
    return this.dataSource.getRepository(McSpotComposeDraft).findOneBy({ userId, creationKey });
  }

  /** Grava a linha nova; a corrida de dois `POST` com a mesma chave perde no índice único e devolve a linha vencedora. */
  private async insert(
    userId: string,
    dto: CreateSpotComposeDraftDto,
    document: SpotComposeDescriptor,
  ): Promise<{ row: McSpotComposeDraft; created: boolean }> {
    const repo = this.dataSource.getRepository(McSpotComposeDraft);
    const now = new Date();
    try {
      const row = await repo.save(
        repo.create({
          userId,
          title: dto.title?.trim() || SPOT_COMPOSE_DEFAULT_TITLE,
          tier: dto.tier ?? SPOT_COMPOSE_DEFAULT_TIER,
          preset: dto.preset ?? SPOT_COMPOSE_DEFAULT_PRESET,
          format: document.format,
          document,
          revision: 1,
          lastMutationId: null,
          creationKey: dto.creationKey,
          spotId: null,
          createdAt: now,
          updatedAt: now,
        }),
      );
      return { row, created: true };
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      return { row: await this.findByKey(userId, dto.creationKey), created: false };
    }
  }
}

/**
 * Presença (400 no `document`, que o pipe global não confere no corpo `{}`), estrutura (400) e normalização do
 * descritor que chegou no corpo, nesta ordem.
 */
export function parseComposeDocument(
  body: Parameters<typeof assertComposeStructure>[0] | null | undefined,
): SpotComposeDescriptor {
  if (!body) composeInvalid('document', 'O descritor da peça é obrigatório.');
  assertComposeStructure(body);
  return normalizeComposeDescriptor(body);
}
