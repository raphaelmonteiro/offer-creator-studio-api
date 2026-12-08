import { GUARDS_METADATA } from '@nestjs/common/constants';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { CreditsService } from '../../shared/credits/credits.service';
import {
  RENDER_REQUIREMENT_IDS,
  summarizeRenderPreflight,
} from '../../shared/ffmpeg/render-preflight';
import { MediaAssetsService } from '../../shared/media-assets/media-assets.service';
import { AnimationQueueService } from '../../shared/queue/animation-queue.service';
import { SystemSettingsService } from '../../shared/settings/system-settings.service';
import { WORKER_HEARTBEAT_KEY } from '../../shared/settings/worker-heartbeat.service';
import { TaskTransitionService } from '../../shared/state/task-transition.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CommercialsController } from './commercials.controller';
import { CommercialsService } from './commercials.service';
import { McEnabledGuard } from './mc-enabled.guard';
import { McArtService } from './services/mc-art.service';
import { McFromArtService } from './services/mc-from-art.service';
import { McPiecesService } from './services/mc-pieces.service';
import { McFromPieceService } from './services/mc-from-piece.service';
import { McPieceBackgroundService } from './services/mc-piece-background.service';
import { McKitCandidatesService } from './services/mc-kit-candidates.service';
import { McKitsService } from './services/mc-kits.service';
import { McProjectActionsService } from './services/mc-project-actions.service';
import { McQualityService } from './services/mc-quality.service';
import { McVoicesService } from './services/mc-voices.service';

/**
 * `GET /commercials/config` (achado da verificação manual): a UI só oferece
 * os formatos que a criação admitiria — `MC_FORMATS` + executor v2 — e mostra
 * quando o worker não tem o necessário para renderizar um formato.
 */
describe('CommercialsService.getConfig — formatos habilitados + render do heartbeat', () => {
  let settings: { get: jest.Mock; getFresh: jest.Mock };
  let service: CommercialsService;

  const preflight = (missing: string[]) =>
    summarizeRenderPreflight(
      RENDER_REQUIREMENT_IDS.map((id) => ({
        id,
        ok: !missing.includes(id),
        version: missing.includes(id) ? null : id,
        detail: missing.includes(id) ? `${id}: não encontrado` : undefined,
      })),
      '2026-10-12T00:00:00.000Z',
    );

  beforeEach(() => {
    settings = { get: jest.fn(), getFresh: jest.fn().mockResolvedValue(null) };
    service = new CommercialsService(
      {} as DataSource,
      {} as TaskTransitionService,
      {} as AnimationQueueService,
      settings as unknown as SystemSettingsService,
      {} as CreditsService,
      {} as MediaAssetsService,
    );
  });

  it('MC_FORMATS=talking_art com v2=all → só scenes e talking_art; render null sem heartbeat', async () => {
    const config = await service.getConfig({ MC_FORMATS: 'talking_art', MC_PIPELINE_V2: 'all' });
    expect(config).toEqual({
      formats: {
        scenes: true,
        talking_art: true,
        offer_carousel: false,
        offer_piece: false,
        spot: false,
      },
      render: null,
      characterCutout: { enabled: false },
      talkContinuous: { enabled: false, chunkMaxS: { economico: 10, premium: 10, logo: 10 } },
      spot: null,
    });
    expect(settings.getFresh).toHaveBeenCalledWith(WORKER_HEARTBEAT_KEY);
  });

  it('MC_CHARACTER_CUTOUT=true liga o recorte no config; sem a variável fica desligado', async () => {
    expect((await service.getConfig({})).characterCutout).toEqual({ enabled: false });
    expect((await service.getConfig({ MC_CHARACTER_CUTOUT: 'true' })).characterCutout).toEqual({
      enabled: true,
    });
  });

  it('MC_TALK_CONTINUOUS informa a flag (padrão desligada) e o teto efetivo do trecho por motor', async () => {
    expect((await service.getConfig({})).talkContinuous.enabled).toBe(false);
    const on = await service.getConfig({ MC_TALK_CONTINUOUS: 'true' });
    expect(on.talkContinuous).toEqual({
      enabled: true,
      chunkMaxS: { economico: 10, premium: 10, logo: 10 },
    });
    const wide = await service.getConfig({ MC_TALK_CONTINUOUS: 'true', MC_TALK_CHUNK_MAX_S: '' });
    expect(wide.talkContinuous.chunkMaxS).toEqual({ economico: 15, premium: 15, logo: 15 });
    const low = await service.getConfig({ MC_TALK_CHUNK_MAX_S: '8' });
    expect(low.talkContinuous.chunkMaxS.economico).toBe(8);
  });

  it('MC_FORMATS vazio → só scenes (o F3 nunca é gated por MC_FORMATS)', async () => {
    const config = await service.getConfig({ MC_PIPELINE_V2: 'all' });
    expect(config.formats).toEqual({
      scenes: true,
      talking_art: false,
      offer_carousel: false,
      offer_piece: false,
      spot: false,
    });
  });

  it('formato listado sem MC_PIPELINE_V2=all não conta como habilitado (a criação daria PIPELINE_V2_REQUIRED)', async () => {
    const config = await service.getConfig({
      MC_FORMATS: 'talking_art,offer_carousel',
      MC_PIPELINE_V2: 'cohort',
    });
    expect(config.formats).toEqual({
      scenes: true,
      talking_art: false,
      offer_carousel: false,
      offer_piece: false,
      spot: false,
    });
  });

  it('spot em MC_FORMATS: formats.spot true (sem exigir MC_PIPELINE_V2) e bloco spot preenchido', async () => {
    const config = await service.getConfig({ MC_FORMATS: 'spot' });
    expect(config.formats).toMatchObject({ spot: true, talking_art: false });
    expect(config.spot).toMatchObject({ offers: { min: 1, max: 6 }, candidatesPerRound: 1 });
  });

  it('modo "Compor a peça": spot.composed só com MC_SPOT_COMPOSED_ENABLED=true; sem ele a chave não existe', async () => {
    const off = await service.getConfig({ MC_FORMATS: 'spot' });
    expect(Object.keys(off.spot as object)).not.toContain('composed');
    const on = await service.getConfig({ MC_FORMATS: 'spot', MC_SPOT_COMPOSED_ENABLED: 'true' });
    expect(on.spot?.composed).toMatchObject({ defaultFormat: '9:16', cardsMax: 12, spokenMax: 6 });
    expect(on.formats).toMatchObject({ spot: true });
  });

  it('render = worker.render.formats do heartbeat (sem navegador → offer_carousel indisponível)', async () => {
    settings.getFresh.mockResolvedValue({
      at: '2026-10-12T00:00:00.000Z',
      pid: 1,
      render: preflight(['browser']),
    });
    const config = await service.getConfig({
      MC_FORMATS: 'talking_art,offer_carousel',
      MC_PIPELINE_V2: 'all',
    });
    expect(config.formats).toEqual({
      scenes: true,
      talking_art: true,
      offer_carousel: true,
      offer_piece: false,
      spot: false,
    });
    expect(config.render).toEqual({
      scenes: { available: true, missing: [] },
      talking_art: { available: true, missing: [] },
      offer_carousel: { available: false, missing: ['browser'] },
      offer_piece: { available: false, missing: ['browser'] },
      // spot (spot-ator-unico 1.13): SpotCanvas também precisa do navegador
      spot: { available: false, missing: ['browser'] },
    });
  });

  it('compositor que não roda: spot e carrossel ficam indisponíveis e a peça segue como o resto', async () => {
    settings.getFresh.mockResolvedValue({
      at: '2026-10-12T00:00:00.000Z',
      pid: 1,
      render: preflight(['compositor']),
    });
    const config = await service.getConfig({ MC_FORMATS: 'spot,offer_carousel' });
    expect(config.render).toEqual({
      scenes: { available: true, missing: [] },
      talking_art: { available: true, missing: [] },
      offer_carousel: { available: false, missing: ['compositor'] },
      offer_piece: { available: true, missing: [] },
      spot: { available: false, missing: ['compositor'] },
    });
  });

  it('pacote de templates ausente: carrossel e peça ficam indisponíveis e o spot segue', async () => {
    settings.getFresh.mockResolvedValue({
      at: '2026-10-12T00:00:00.000Z',
      pid: 1,
      render: preflight(['templates']),
    });
    const config = await service.getConfig({ MC_FORMATS: 'spot,offer_carousel' });
    expect(config.render?.offer_carousel).toEqual({ available: false, missing: ['templates'] });
    expect(config.render?.offer_piece).toEqual({ available: false, missing: ['templates'] });
    expect(config.render?.spot).toEqual({ available: true, missing: [] });
  });

  it('heartbeat sem preflight ou leitura falhando → render null (desconhecido, não bloqueia)', async () => {
    settings.getFresh.mockResolvedValueOnce({ at: '2026-10-12T00:00:00.000Z', pid: 1 });
    expect((await service.getConfig({ MC_FORMATS: 'talking_art' })).render).toBeNull();
    settings.getFresh.mockRejectedValueOnce(new Error('relation does not exist'));
    expect((await service.getConfig({ MC_FORMATS: 'talking_art' })).render).toBeNull();
  });

  it('token desconhecido em MC_FORMATS é erro de configuração (mesmo parse do boot)', async () => {
    await expect(service.getConfig({ MC_FORMATS: 'video_magico' })).rejects.toThrow(
      /MC_FORMATS: formato desconhecido/,
    );
  });
});

describe('CommercialsController — GET /commercials/config', () => {
  it('delega ao service, atrás do JWT e do McEnabledGuard (404 MC_DISABLED com o módulo desligado)', async () => {
    const config = {
      formats: { scenes: true, talking_art: true, offer_carousel: false, offer_piece: false },
      render: null,
    };
    const commercials = { getConfig: jest.fn().mockResolvedValue(config) };
    const controller = new CommercialsController(
      commercials as unknown as CommercialsService,
      {} as McKitsService,
      {} as McKitCandidatesService,
      {} as McVoicesService,
      {} as McProjectActionsService,
      {} as McQualityService,
      {} as SystemSettingsService,
      {} as ConfigService,
      {} as McArtService,
      {} as McFromArtService,
      {} as McPiecesService,
      {} as McFromPieceService,
      {} as McPieceBackgroundService,
    );
    await expect(controller.getConfig()).resolves.toBe(config);
    expect(commercials.getConfig).toHaveBeenCalledTimes(1);

    const guards = Reflect.getMetadata(GUARDS_METADATA, CommercialsController) as unknown[];
    expect(guards).toEqual([JwtAuthGuard, McEnabledGuard]);
  });
});
