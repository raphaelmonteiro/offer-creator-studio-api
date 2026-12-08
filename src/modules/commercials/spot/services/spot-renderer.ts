import { Injectable, OnModuleDestroy } from '@nestjs/common';
import * as fs from 'fs/promises';
import * as path from 'path';
import { bootCwd } from '../../../../common/config/uploads-dir';
import { FfmpegRunner } from '../../../../shared/ffmpeg/ffmpeg-runner';
import {
  mcCarouselRendererKind,
  McCarouselRendererKind,
} from '../../../../shared/ffmpeg/mc-carousel-renderer-kind';
import { resolveRemotionPackages } from '../../../../shared/ffmpeg/resolve-remotion-packages';
import { TerminalProviderError } from '../../../../shared/providers/provider-errors';
import { mcCompositionVersion } from '../../domain/mc-render.config';
import { RemotionCarouselRenderer, RemotionModules } from '../../services/mc-carousel-renderer';
import { SPOT_CANVAS_ID } from '../../spot-canvas/spot-canvas.geometry';
import { SpotCanvasProps, spotCanvasPropsIssues } from '../../spot-canvas/spot-canvas.props';
import { buildSpotMockArgs, SpotMockFiles } from '../domain/spot-canvas-mock-graph';

export interface SpotRenderRequest {
  props: SpotCanvasProps;
  /** Arquivos locais das mídias (o mock lê do disco; o Remotion busca as URLs das props). */
  files: SpotMockFiles;
  outputPath: string;
  onProgress?: (pct: number) => Promise<void> | void;
}

export interface SpotRenderResult {
  outputPath: string;
  renderer: McCarouselRendererKind;
  compositionVersion: string;
}

/** Entrada do bundle: a FONTE da composição, no checkout do repo (local e VM). */
export const SPOT_CANVAS_ENTRY = 'src/modules/commercials/spot-canvas/index.ts';

/**
 * Carrega `remotion`, `@remotion/bundler` e `@remotion/renderer` do `node_modules` do próprio
 * backend (design 10.7: nenhum `@chroma/video-templates`), pela mesma resolução que o preflight do
 * worker prova (`resolveRemotionPackages`). Peça ausente → `RENDER_UNAVAILABLE`
 * (terminal, sem retry). O "núcleo" devolvido só informa o id da composição e a versão.
 */
export async function loadSpotRemotionModules(
  env: NodeJS.ProcessEnv = process.env,
): Promise<RemotionModules> {
  try {
    const root = bootCwd();
    const entryPoint = path.join(root, SPOT_CANVAS_ENTRY);
    await fs.access(entryPoint);
    const packages = resolveRemotionPackages(root);
    if (!packages.ok) throw new Error(packages.reason);
    const [bundler, renderer] = await Promise.all([
      import(packages.bundler),
      import(packages.renderer),
    ]);
    return {
      bundler,
      renderer,
      core: {
        OFFER_CAROUSEL_COMPOSITION_ID: SPOT_CANVAS_ID,
        COMPOSITION_VERSION: mcCompositionVersion(env),
      },
      entryPoint,
    };
  } catch (err) {
    throw new TerminalProviderError(
      `Renderizador do spot indisponível neste worker: ${((err as Error)?.message ?? '').slice(0, 300)}`,
      'RENDER_UNAVAILABLE',
    );
  }
}

/**
 * Codificação do MP4 do spot (design 10.7, D9b): a arte fora da região tem de sair com PSNR ≥ 50 dB.
 * `crf 3` baixa a perda do H.264; `png` evita o JPEG (qualidade 80) que o Remotion usa por padrão nos
 * quadros e que sozinho limita a ≈ 40 dB. Só o spot; o carrossel F2 segue no padrão.
 */
export const SPOT_VIDEO_ENCODE = { crf: 3, imageFormat: 'png' } as const;

/** Propriedades das props validadas antes de abrir navegador ou ffmpeg (falha rápida, sem gasto). */
function assertValidProps(props: SpotCanvasProps): void {
  const issues = spotCanvasPropsIssues(props);
  if (issues.length > 0) {
    throw new TerminalProviderError(
      `Props do SpotCanvas inválidas: ${issues.join(' | ').slice(0, 400)}`,
      'SPOT_CANVAS_PROPS_INVALID',
    );
  }
}

/**
 * Render do `SpotCanvas` (design 10.7). Real: reaproveita o mecanismo do F2 — bundle uma vez por
 * processo, navegador único (`MC_RENDER_BROWSER`), watchdog e `render_interrupted` — apontando-o
 * para a composição do spot. Mock (`MC_PIPELINE_PROVIDER=mock` ou `MC_CAROUSEL_RENDERER=mock`):
 * a mesma geometria em ffmpeg, sem perdas.
 */
@Injectable()
export class SpotRendererService implements OnModuleDestroy {
  private remotion: RemotionCarouselRenderer<SpotCanvasProps> | null = null;

  constructor(private readonly ffmpeg: FfmpegRunner) {}

  kind(env: NodeJS.ProcessEnv = process.env): McCarouselRendererKind {
    return mcCarouselRendererKind(env);
  }

  async render(
    request: SpotRenderRequest,
    env: NodeJS.ProcessEnv = process.env,
  ): Promise<SpotRenderResult> {
    assertValidProps(request.props);
    if (this.kind(env) === 'mock') return this.renderMock(request, env);
    this.remotion =
      this.remotion ?? new RemotionCarouselRenderer<SpotCanvasProps>(env, loadSpotRemotionModules);
    const result = await this.remotion.render({
      props: request.props,
      localFiles: {},
      outputPath: request.outputPath,
      tempDir: path.dirname(request.outputPath),
      onProgress: request.onProgress,
      encode: SPOT_VIDEO_ENCODE,
    });
    return { ...result };
  }

  private async renderMock(request: SpotRenderRequest, env: NodeJS.ProcessEnv) {
    const { args, durationMs } = buildSpotMockArgs(
      request.props,
      request.files,
      request.outputPath,
    );
    await this.ffmpeg.run(args, {
      durationMs,
      timeoutMs: 300_000,
      onProgress: async (pct) => {
        await request.onProgress?.(pct);
      },
    });
    return {
      outputPath: request.outputPath,
      renderer: 'mock' as const,
      compositionVersion: mcCompositionVersion(env),
    };
  }

  async onModuleDestroy(): Promise<void> {
    await this.remotion?.dispose();
  }
}
