import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { AnimationQueueService, QUEUES } from '../../../../shared/queue/animation-queue.service';
import { assertSpotFormatEnabled, mcExpireForQueue } from '../../domain/mc-pipeline.config';
import { spotErrorToHttp } from '../domain/spot-errors';
import {
  assertChoosable,
  countVetoed,
  normalizeVetoes,
  reviewStatusFor,
  SpotVeto,
} from '../domain/spot-review';
import { SpotStatus } from '../domain/spot-state-machine';
import { SpotChooseDto, SpotVetoesDto } from '../dto/spot-review.dto';
import { McSpot } from '../entities/mc-spot.entity';
import { McSpotCandidate } from '../entities/mc-spot-candidate.entity';
import { McSpotVersion } from '../entities/mc-spot-version.entity';
import { findOwnedSpot } from './spot-lookup';
import { SpotCommandResult } from './spot-prepare.service';
import { SpotStateService } from './spot-state.service';
import { SpotViewService } from './spot-view.service';

/** Estados em que o gate humano aceita veto. */
const VETO_STATUSES: readonly SpotStatus[] = ['in_review', 'rejected'];
/** Estados em que `choose` monta (de `finalized`, só para trocar por OUTRA tomada). */
const CHOOSE_STATUSES: readonly SpotStatus[] = ['in_review', 'finalized'];

export const invalidState = (status: string, allowed: readonly string[]) =>
  new ConflictException({
    code: 'SPOT_INVALID_STATE',
    message: 'Este vídeo não está num estado que permita esta ação.',
    details: { status, allowed },
  });

const candidateChosen = () =>
  new ConflictException({
    code: 'SPOT_CANDIDATE_CHOSEN',
    message:
      'Esta gravação já foi escolhida para o vídeo e não pode mais ser vetada. Para usar outra, escolha a outra gravação.',
  });
const notFound = (code: string, message: string) => new NotFoundException({ code, message });

/**
 * Gate humano (design 7.3 rotas 12 e 13): vetos por tomada (idempotentes, comutativos), escolha
 * da tomada (idempotente) e a ida à montagem. Veto bloqueia a escolha e conta no `rerollRate`;
 * quando nenhuma tomada fica escolhível a versão vai a `rejected` (única saída: gerar outro) e
 * volta a `in_review` se um veto for limpo. Escolher dispara `in_review → approved → assembling`
 * e enfileira a montagem em `mc.render`; nada é cobrado (crédito é só da cotação).
 */
@Injectable()
export class SpotReviewService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly state: SpotStateService,
    private readonly queue: AnimationQueueService,
    private readonly views: SpotViewService,
  ) {}

  async setVetoes(
    userId: string,
    target: { spotId: string; version: number; candidateId: string },
    dto: SpotVetoesDto,
  ) {
    assertSpotFormatEnabled();
    const spot = await findOwnedSpot(this.dataSource, userId, target.spotId);
    const { version, candidate } = await this.locate(spot, target.version, target.candidateId);
    // tomada escolhida vem primeiro: com a versão já em montagem/entregue (`assembling`, `finalized`)
    // a resposta útil é "já foi escolhida", não o estado genérico (O5, D47)
    if (candidate.chosen) throw candidateChosen();
    if (!VETO_STATUSES.includes(version.status as SpotStatus)) {
      throw invalidState(version.status, VETO_STATUSES);
    }
    await this.dataSource.transaction((manager) =>
      this.applyVetoes(manager, {
        spot,
        version,
        candidateId: candidate.id,
        vetoes: normalizeVetoes(dto.vetoes),
      }),
    );
    const fresh = await this.dataSource.getRepository(McSpotVersion).findOneByOrFail({
      id: version.id,
    });
    return this.views.versionView(fresh);
  }

  /** Grava o conjunto, recontabiliza o `vetoCount` e move `in_review` ↔ `rejected` na mesma transação. */
  private async applyVetoes(
    manager: EntityManager,
    args: { spot: McSpot; version: McSpotVersion; candidateId: string; vetoes: SpotVeto[] },
  ): Promise<void> {
    const { spot, version, candidateId, vetoes } = args;
    const locked = await manager.findOneOrFail(McSpotVersion, {
      where: { id: version.id },
      lock: { mode: 'pessimistic_write' },
    });
    await manager.update(McSpotCandidate, { id: candidateId }, { vetoes });
    const rows = await manager.findBy(McSpotCandidate, { versionId: version.id });
    // revalida sobre a linha travada (corrida com `choose`): o erro desfaz o veto gravado acima
    if (!VETO_STATUSES.includes(locked.status as SpotStatus)) {
      throw invalidState(locked.status, VETO_STATUSES);
    }
    if (rows.find((row) => row.id === candidateId)?.chosen) throw candidateChosen();
    const next = reviewStatusFor(rows);
    await manager.update(McSpotVersion, { id: version.id }, { vetoCount: countVetoed(rows) });
    if (next === locked.status) return;
    await this.state.move(manager, {
      spotId: spot.id,
      versionId: version.id,
      from: locked.status as SpotStatus,
      to: next,
    });
  }

  async choose(
    userId: string,
    spotId: string,
    versionNumber: number,
    dto: SpotChooseDto,
  ): Promise<SpotCommandResult> {
    assertSpotFormatEnabled();
    const spot = await findOwnedSpot(this.dataSource, userId, spotId);
    const { version, candidate } = await this.locate(spot, versionNumber, dto.candidateId);
    const assembling: SpotStatus[] = ['approved', 'assembling', 'finalized'];
    if (
      version.chosenCandidateId === candidate.id &&
      assembling.includes(version.status as SpotStatus)
    ) {
      return this.result(spot, true);
    }
    if (
      version.id !== spot.currentVersionId ||
      !CHOOSE_STATUSES.includes(version.status as SpotStatus)
    ) {
      throw invalidState(version.status, CHOOSE_STATUSES);
    }
    try {
      assertChoosable(candidate);
    } catch (err) {
      throw spotErrorToHttp(err);
    }
    await this.dataSource.transaction((manager) =>
      this.approve(manager, { spot, version, candidate, expectedRevision: dto.expectedRevision }),
    );
    return this.result(spot, false);
  }

  /** `from → approved → assembling`, escolha persistida e job de montagem, tudo numa transação. */
  private async approve(
    manager: EntityManager,
    args: {
      spot: McSpot;
      version: McSpotVersion;
      candidate: McSpotCandidate;
      expectedRevision: number;
    },
  ): Promise<void> {
    const { spot, version, candidate } = args;
    const locked = await manager.findOneOrFail(McSpotVersion, {
      where: { id: version.id },
      lock: { mode: 'pessimistic_write' },
    });
    const deliveries = locked.deliveredAssetId
      ? [
          ...locked.deliveries,
          { assetId: locked.deliveredAssetId, replacedAt: new Date().toISOString() },
        ]
      : locked.deliveries;
    const base = { spotId: spot.id, versionId: version.id };
    const approved = await this.state.move(manager, {
      ...base,
      from: locked.status as SpotStatus,
      to: 'approved',
      expectedRevision: args.expectedRevision,
      patch: { chosenCandidateId: candidate.id, deliveries },
    });
    if (!approved) throw invalidState(locked.status, CHOOSE_STATUSES);
    await manager.update(McSpotCandidate, { versionId: version.id }, { chosen: false });
    await manager.update(McSpotCandidate, { id: candidate.id }, { chosen: true });
    await this.state.move(manager, { ...base, from: 'approved', to: 'assembling' });
    await enqueueAssembly(
      this.queue,
      manager,
      { spotId: spot.id, versionId: version.id },
      `${candidate.id}:${spot.revision}`,
    );
  }

  /** Versão do spot (404 se não é dele) e tomada da versão (404 se é de outro spot ou inexistente). */
  private async locate(spot: McSpot, versionNumber: number, candidateId: string) {
    const version = await this.dataSource
      .getRepository(McSpotVersion)
      .findOneBy({ spotId: spot.id, version: versionNumber });
    if (!version) throw notFound('SPOT_VERSION_NOT_FOUND', 'Versão não encontrada.');
    const candidate = await this.dataSource
      .getRepository(McSpotCandidate)
      .findOneBy({ id: candidateId, versionId: version.id });
    if (!candidate) throw notFound('SPOT_CANDIDATE_NOT_FOUND', 'Gravação não encontrada.');
    return { version, candidate };
  }

  private async result(spot: McSpot, replayed: boolean): Promise<SpotCommandResult> {
    const fresh = await findOwnedSpot(this.dataSource, spot.userId, spot.id);
    return { view: await this.views.load(fresh), replayed };
  }
}

/** Job da montagem: fila `mc.render` (um navegador por vez, gate de recursos), `type: 'spot_assemble'`. */
export function enqueueAssembly(
  queue: AnimationQueueService,
  manager: EntityManager,
  job: { spotId: string; versionId: string },
  token: string | number,
): Promise<string | null> {
  return queue.publish(
    QUEUES.MC_RENDER,
    { type: 'spot_assemble', ...job },
    {
      manager,
      expireInSeconds: mcExpireForQueue(QUEUES.MC_RENDER),
      singletonKey: `spot-assemble:${job.versionId}:${token}`,
    },
  );
}
