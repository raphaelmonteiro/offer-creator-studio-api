import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TerminalProviderError } from '../../../../shared/providers/provider-errors';
import { TaskTransitionService } from '../../../../shared/state/task-transition.service';
import { CommercialsService } from '../../commercials.service';
import { SpotCompiled } from '../domain/spot-compiled';
import { spotEngines } from '../domain/spot-engine-config';
import { migrateSpotDocument } from '../domain/spot-document.migrations';
import { McSpot } from '../entities/mc-spot.entity';
import { McSpotCandidate } from '../entities/mc-spot-candidate.entity';
import { McSpotVersion } from '../entities/mc-spot-version.entity';
import { recordSpotAdminAlertOnce } from './spot-admin-alert';
import { SpotAssemblyService } from './spot-assembly.service';
import { spotFailureFrom } from './spot-failure';
import { SpotStateService } from './spot-state.service';

export interface SpotAssembleJob {
  spotId: string;
  versionId: string;
}

/**
 * Trabalho da fila `mc.render` com `type: 'spot_assemble'`: monta a tomada escolhida
 * (`SpotAssemblyService`: SpotCanvas + finalize) e fecha `assembling → finalized` com a entrega.
 * Job repetido ou atrasado (versão fora de `assembling`) é no-op; falha vai a `needs_attention`
 * com o texto do catálogo, sem mexer em créditos.
 */
@Injectable()
export class SpotAssemblyJobService {
  private readonly logger = new Logger(SpotAssemblyJobService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly assembly: SpotAssemblyService,
    private readonly state: SpotStateService,
    private readonly commercials: CommercialsService,
    private readonly transitions: TaskTransitionService,
  ) {}

  async run(job: SpotAssembleJob): Promise<void> {
    const version = await this.dataSource
      .getRepository(McSpotVersion)
      .findOneBy({ id: job.versionId, spotId: job.spotId });
    const spot = await this.dataSource.getRepository(McSpot).findOneBy({ id: job.spotId });
    if (!version || !spot || version.status !== 'assembling') return;
    try {
      await this.finalize(spot, version);
    } catch (err) {
      this.logger.warn(
        `Spot ${spot.id} v${version.version}: montagem falhou: ${(err as Error).message}`,
      );
      await this.fail(spot, version, err);
    }
  }

  private async finalize(spot: McSpot, version: McSpotVersion): Promise<void> {
    const candidate = await this.dataSource
      .getRepository(McSpotCandidate)
      .findOneBy({ id: version.chosenCandidateId as string });
    if (!candidate?.assetId) {
      throw new TerminalProviderError('Tomada escolhida sem arquivo', 'missing_input_asset');
    }
    const compiled = version.compiled as unknown as SpotCompiled;
    const final = await this.assembly.assemble({
      userId: spot.userId,
      spotId: spot.id,
      versionId: version.id,
      versionNumber: version.version,
      document: migrateSpotDocument(version.document),
      compiled,
      clipAssetId: candidate.assetId,
      window: windowOf(candidate.measured),
      engineAspectRatios: spotEngines()[candidate.engineKey].aspectRatios,
    });
    await this.dataSource.transaction((manager) =>
      this.state.move(manager, {
        spotId: spot.id,
        versionId: version.id,
        from: 'assembling',
        to: 'finalized',
        patch: { deliveredAssetId: final.id, finalizedAt: new Date(), failure: null },
      }),
    );
  }

  private async fail(spot: McSpot, version: McSpotVersion, err: unknown): Promise<void> {
    const { failure, alert } = spotFailureFrom(err);
    let line: string | null = null;
    await this.dataSource.transaction(async (manager) => {
      const moved = await this.state.move(manager, {
        spotId: spot.id,
        versionId: version.id,
        from: 'assembling',
        to: 'needs_attention',
        patch: { failure: { ...failure, stage: 'assemble' } },
      });
      if (moved && alert) {
        line = await recordSpotAdminAlertOnce(
          manager,
          { commercials: this.commercials, transitions: this.transitions },
          spot,
          failure,
        );
      }
    });
    if (line) this.logger.error(line);
  }
}

/** Janela gravada no ingest (`measured.window`); ausente = o clipe cobre a região. */
export function windowOf(
  measured: Record<string, unknown> | null,
): { scale: number; dx: number; dy: number } | undefined {
  const w = measured?.window as { scale?: number; dx?: number; dy?: number } | undefined;
  if (!w || [w.scale, w.dx, w.dy].some((n) => typeof n !== 'number')) return undefined;
  return { scale: w.scale as number, dx: w.dx as number, dy: w.dy as number };
}
