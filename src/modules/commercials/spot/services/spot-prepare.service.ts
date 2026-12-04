import { ConflictException, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AnimationQueueService, QUEUES } from '../../../../shared/queue/animation-queue.service';
import { CommercialsService } from '../../commercials.service';
import { mcExpireForQueue, assertSpotFormatEnabled } from '../../domain/mc-pipeline.config';
import { mergeVoiceDelivery, resolveVoiceDelivery } from '../../domain/mc-voice-delivery';
import { beatTtsText } from '../domain/spot-beats';
import { computeCompileHash } from '../domain/spot-compiled';
import { SpotDocument } from '../domain/spot-document';
import { migrateSpotDocument } from '../domain/spot-document.migrations';
import { parseSpotConfig } from '../domain/spot-engine-config';
import { SpotRuleError, spotErrorToHttp } from '../domain/spot-errors';
import { assertDocumentPreparable } from '../domain/spot-prepare-rules';
import { SPOT_EDITABLE_STATUSES, SpotStatus } from '../domain/spot-state-machine';
import { McSpot } from '../entities/mc-spot.entity';
import { McSpotVersion } from '../entities/mc-spot-version.entity';
import { SpotCharacterCoverageService } from './spot-character-coverage.service';
import { SpotExecutionService } from './spot-execution.service';
import { currentVersionOf, findOwnedSpot } from './spot-lookup';
import { SpotStateService } from './spot-state.service';
import { beatTtsHash } from './spot-tts.service';
import { SpotViewService } from './spot-view.service';

/** A fala de um beat pode ser regerada 3 vezes por versão (design 7.3, rota 9). */
export const SPOT_SPEECH_REGENERATIONS_MAX = 3;

export interface SpotCommandResult {
  view: Awaited<ReturnType<SpotViewService['load']>>;
  /** `true` = repetição: nada novo foi enfileirado nem cobrado (a rota responde 200 em vez de 202). */
  replayed: boolean;
}

const invalidState = (status: string, allowed: readonly string[]) =>
  new ConflictException({
    code: 'SPOT_INVALID_STATE',
    message: 'Este vídeo não está num estado que permita esta ação.',
    details: { status, allowed },
  });

/**
 * `prepare` e `regenerate-speech` (design 7.3 rotas 8 e 9): validam TUDO que não precisa de áudio
 * (422 antes de qualquer gasto), movem a versão para `compiling` por CAS (revisão velha = 409 sem
 * efeito) e enfileiram o compilador em `mc.spot` na MESMA transação. Idempotentes: já `compiling`
 * ou `compiled` com o mesmo hash devolve o estado atual, sem nova chamada paga.
 */
@Injectable()
export class SpotPrepareService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly state: SpotStateService,
    private readonly queue: AnimationQueueService,
    private readonly views: SpotViewService,
    private readonly executions: SpotExecutionService,
    private readonly commercials: CommercialsService,
    private readonly coverage: SpotCharacterCoverageService,
  ) {}

  async prepare(
    userId: string,
    spotId: string,
    expectedRevision: number,
  ): Promise<SpotCommandResult> {
    assertSpotFormatEnabled();
    const spot = await findOwnedSpot(this.dataSource, userId, spotId);
    const version = await currentVersionOf(this.dataSource, spot);
    const document = migrateSpotDocument(version.document);
    if (this.isReplay(version, document)) return this.result(spot, true);
    if (version.status !== 'draft') throw invalidState(version.status, ['draft']);
    try {
      assertDocumentPreparable(document, parseSpotConfig().offersMax);
      await this.commercials.assertRenderAvailable('spot');
      await this.coverage.assertSpotUncovered(userId, document);
    } catch (err) {
      throw spotErrorToHttp(err);
    }
    await this.start(spot, version, { expectedRevision, from: 'draft' });
    return this.result(spot, false);
  }

  async regenerateSpeech(
    userId: string,
    spotId: string,
    beatId: string,
    expectedRevision: number,
  ): Promise<SpotCommandResult> {
    assertSpotFormatEnabled();
    const spot = await findOwnedSpot(this.dataSource, userId, spotId);
    const version = await currentVersionOf(this.dataSource, spot);
    const document = migrateSpotDocument(version.document);
    const beat = document.beats.find((b) => b.id === beatId);
    if (!beat) {
      throw new HttpException(
        { code: 'SPOT_BEAT_NOT_FOUND', message: 'Frase não encontrada neste vídeo.' },
        HttpStatus.NOT_FOUND,
      );
    }
    if (version.status !== 'compiled') throw invalidState(version.status, ['compiled']);
    await this.assertSpeechBudget(version, document, beatId);
    await this.start(spot, version, {
      expectedRevision,
      from: 'compiled',
      regenerateBeatId: beatId,
    });
    return this.result(spot, false);
  }

  private isReplay(version: McSpotVersion, document: SpotDocument): boolean {
    if (version.status === 'compiling') return true;
    return version.status === 'compiled' && version.compileHash === computeCompileHash(document);
  }

  /** Execuções de TTS deste texto neste beat: a 1ª + até 3 regerações. */
  private async assertSpeechBudget(
    version: McSpotVersion,
    document: SpotDocument,
    beatId: string,
  ): Promise<void> {
    const beat = document.beats.find((b) => b.id === beatId) as SpotDocument['beats'][number];
    const delivery = mergeVoiceDelivery(resolveVoiceDelivery(), document.character.voiceDelivery);
    const hash = beatTtsHash({
      voiceId: document.character.voiceId,
      delivery,
      ttsText: beatTtsText(beat, document.character.lexicon),
    });
    const runs = await this.executions.countSpeechRuns(version.id, beatId, hash);
    if (runs > SPOT_SPEECH_REGENERATIONS_MAX) {
      throw spotErrorToHttp(
        new SpotRuleError(
          'SPOT_SPEECH_RETRY_LIMIT',
          'Esta frase já foi gravada de novo 3 vezes. Mude o texto ou o produto para gerar outra fala.',
          { beatId },
        ),
      );
    }
  }

  /** CAS para `compiling` (de `compiled` passa por `draft`, dentro da matriz) + job na mesma transação. */
  private async start(
    spot: McSpot,
    version: McSpotVersion,
    opts: { expectedRevision: number; from: 'draft' | 'compiled'; regenerateBeatId?: string },
  ): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      let from: SpotStatus = opts.from;
      let expected: number | undefined = opts.expectedRevision;
      if (from === 'compiled') {
        const edited = await this.state.move(manager, {
          spotId: spot.id,
          versionId: version.id,
          from: 'compiled',
          to: 'draft',
          expectedRevision: expected,
        });
        if (!edited) throw invalidState('compiled', SPOT_EDITABLE_STATUSES);
        from = 'draft';
        expected = undefined;
      }
      const moved = await this.state.move(manager, {
        spotId: spot.id,
        versionId: version.id,
        from,
        to: 'compiling',
        expectedRevision: expected,
      });
      if (!moved) throw invalidState('compiling', [from]);
      const fresh = await manager.findOneByOrFail(McSpot, { id: spot.id });
      await this.queue.publish(
        QUEUES.MC_SPOT,
        {
          kind: 'compile',
          spotId: spot.id,
          versionId: version.id,
          ...(opts.regenerateBeatId ? { regenerateBeatId: opts.regenerateBeatId } : {}),
        },
        {
          manager,
          expireInSeconds: mcExpireForQueue(QUEUES.MC_SPOT),
          singletonKey: `spot-compile:${version.id}:${fresh.revision}`,
        },
      );
    });
  }

  private async result(spot: McSpot, replayed: boolean): Promise<SpotCommandResult> {
    const fresh = await findOwnedSpot(this.dataSource, spot.userId, spot.id);
    return { view: await this.views.load(fresh), replayed };
  }
}
