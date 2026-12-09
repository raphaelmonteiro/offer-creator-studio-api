import { ConfigService } from '@nestjs/config';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { RenderPreflightProbes } from './render-preflight-probes';
import { RenderPreflightService } from './render-preflight.service';

export interface PreflightWorld {
  service: RenderPreflightService;
  /** Pasta temporária com os "binários" e a fonte falsos; apague no `afterEach`. */
  dir: string;
  /** Script executável que responde a `-version` e `--version` (serve de ffmpeg, ffprobe e navegador). */
  tool: string;
  env: Record<string, string>;
  cleanup(): void;
}

/**
 * Serviço do preflight com ferramentas falsas que passam (ffmpeg, ffprobe, fonte e navegador) e o
 * ambiente do caso por cima: o caso só decide o que muda (`MC_PIPELINE_PROVIDER`, `MC_VIDEO_TEMPLATES_DIR`…)
 * e as provas simuladas do Remotion (A-7); o compositor passa por padrão.
 */
export function preflightWorld(
  extraEnv: Record<string, string> = {},
  probes: Partial<RenderPreflightProbes> = {},
): PreflightWorld {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'preflight-world-'));
  const tool = path.join(dir, 'tool.sh');
  fs.writeFileSync(tool, '#!/bin/sh\necho "tool version 6.1.2"\n', { mode: 0o755 });
  const font = path.join(dir, 'DejaVuSans.ttf');
  fs.writeFileSync(font, 'fonte');
  const env: Record<string, string> = {
    FFMPEG_PATH: tool,
    FFPROBE_PATH: tool,
    MC_RENDER_FONT_FILE: font,
    MC_RENDER_BROWSER: tool,
    MC_PIPELINE_PROVIDER: 'real',
    ...extraEnv,
  };
  const config = { get: (key: string, fallback?: unknown) => env[key] ?? fallback };
  return {
    service: new RenderPreflightService(config as unknown as ConfigService, {
      // a prova real do compositor sobe processos; só os casos dela a pedem (proveRemotionCompositor)
      proveCompositor: async () => ({ ok: true }),
      ...probes,
    }),
    dir,
    tool,
    env,
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}
