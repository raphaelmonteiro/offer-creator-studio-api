import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { SpotCompiled } from '../domain/spot-compiled';
import { SpotDocument } from '../domain/spot-document';
import { roundCost } from '../domain/spot-quote';
import { McSpot } from '../entities/mc-spot.entity';
import { McSpotQuote } from '../entities/mc-spot-quote.entity';
import { McSpotVersion } from '../entities/mc-spot-version.entity';
import { SpotClipProviderResolver } from './spot-clip-provider.resolver';
import { SpotRoundOpener } from './spot-round-opener';
import { SpotStateService } from './spot-state.service';

/** Versões N+1 que já nasceram de uma cotação confirmada: depois do compilador produzem sozinhas. */
const AUTO_PRODUCE_ORIGINS: ReadonlyArray<McSpotVersion['origin']> = [
  'update_offer',
  'edit_script',
  'set_preset',
];

export const isAutoProduceVersion = (version: Pick<McSpotVersion, 'origin'>): boolean =>
  AUTO_PRODUCE_ORIGINS.includes(version.origin);

/**
 * Fim do compilador numa versão N+1 de `update_offer`/`edit_script` (design 11.1): o custo (fala,
 * conferência e clipe) já foi cobrado e gravado no `confirm`, então a versão vai direto de
 * `compiled` para `generating` e abre a rodada de clipes, sem segunda confirmação nem segunda
 * cobrança. Roteiro fora da faixa de duração NÃO chama o motor: `needs_attention` com
 * `spot_duration_out_of_range`; a fala e a conferência já gastas ficam no ledger.
 */
@Injectable()
export class SpotAutoProduceService {
  constructor(
    private readonly state: SpotStateService,
    private readonly opener: SpotRoundOpener,
    private readonly providers: SpotClipProviderResolver,
  ) {}

  async proceed(
    manager: EntityManager,
    args: {
      spot: McSpot;
      version: McSpotVersion;
      document: SpotDocument;
      compiled: SpotCompiled;
    },
  ): Promise<void> {
    const { spot, version, compiled } = args;
    const base = { spotId: spot.id, versionId: version.id };
    const patch = {
      compiled: compiled as unknown as Record<string, unknown>,
      compileHash: compiled.compileHash,
    };
    const tooLong = compiled.warnings.find((w) => w.code === 'SPOT_DURATION_OUT_OF_RANGE');
    if (tooLong) {
      await this.failOutOfRange(manager, { ...base, patch, message: tooLong.message });
      return;
    }
    const round = roundCost({ document: args.document, audioMs: compiled.totalMs });
    this.providers.resolve(round.plan.engine.key);
    await this.state.move(manager, {
      ...base,
      from: 'compiling',
      to: 'compiled',
      patch: { ...patch, failure: null },
    });
    await this.state.move(manager, {
      ...base,
      from: 'compiled',
      to: 'generating',
      patch: { rounds: version.rounds + 1 },
    });
    const quote = await manager.findOneBy(McSpotQuote, { resultVersionId: version.id });
    await this.opener.open(manager, {
      ...base,
      compileHash: compiled.compileHash,
      document: args.document,
      quoteId: quote?.id ?? 'auto',
      roundNumber: version.rounds,
      round,
    });
  }

  /** Duração fora da faixa: a versão vai a `needs_attention` com a mensagem do planejador, sem chamar o motor. */
  private async failOutOfRange(
    manager: EntityManager,
    args: { spotId: string; versionId: string; patch: Record<string, unknown>; message: string },
  ): Promise<void> {
    const failure = {
      code: 'spot_duration_out_of_range',
      message: args.message,
      action: 'ajustar_cena',
      at: new Date().toISOString(),
    };
    await this.state.move(manager, {
      spotId: args.spotId,
      versionId: args.versionId,
      from: 'compiling',
      to: 'needs_attention',
      patch: { ...args.patch, failure },
    });
  }
}
