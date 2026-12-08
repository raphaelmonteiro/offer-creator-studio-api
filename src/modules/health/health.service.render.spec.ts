import * as fs from 'fs';
import { DataSource } from 'typeorm';
import { renderHeartbeat } from '../../shared/ffmpeg/render-heartbeat.testutil';
import { RenderPreflight } from '../../shared/ffmpeg/render-preflight';
import { preflightWorld, PreflightWorld } from '../../shared/ffmpeg/render-preflight.testutil';
import { videoTemplatesPackage } from '../../shared/ffmpeg/video-templates-package.testutil';
import { SystemSettingsService } from '../../shared/settings/system-settings.service';
import { WorkerHeartbeat } from '../../shared/settings/worker-heartbeat.service';
import { HealthService } from './health.service';

async function healthOf(heartbeat: WorkerHeartbeat) {
  const settings = { getFresh: jest.fn().mockResolvedValue(heartbeat) };
  const service = new HealthService(
    { query: jest.fn().mockResolvedValue([{ '?column?': 1 }]) } as unknown as DataSource,
    settings as unknown as SystemSettingsService,
  );
  return (await service.check()).data;
}

/** Spec render-preflight — "Saúde e configuração mostram o motivo" (lado do `/v1/health`). */
describe('HealthService — motivo do render sem Remotion, sem compositor e sem templates', () => {
  it('worker sem o Remotion: o spot sai com missing remotion e details traz o motivo curto', async () => {
    const data = await healthOf(renderHeartbeat({ remotion: '@remotion/bundler: não encontrado' }));
    expect(data.worker.render?.formats.spot).toEqual({ available: false, missing: ['remotion'] });
    expect(data.worker.render?.formats.scenes.available).toBe(true);
    expect(data.worker.render?.details.remotion).toBe('@remotion/bundler: não encontrado');
  });

  it('worker completo: details sem os três ids e todos os formatos com missing vazio', async () => {
    const data = await healthOf(renderHeartbeat());
    expect(data.worker.render?.details).toEqual({});
    for (const format of Object.values(data.worker.render?.formats ?? {})) {
      expect(format).toEqual({ available: true, missing: [] });
    }
  });

  describe('motivo público, produzido pelo preflight de verdade', () => {
    let world: PreflightWorld;
    let templates: string;
    afterEach(() => {
      world?.cleanup();
      if (templates) fs.rmSync(templates, { recursive: true, force: true });
    });

    it('compositor que cai e pacote de templates sem o núcleo: a resposta não tem caminho, usuário nem pilha', async () => {
      templates = videoTemplatesPackage({ core: null });
      world = preflightWorld(
        { MC_VIDEO_TEMPLATES_DIR: templates },
        {
          proveCompositor: async () => ({
            ok: false,
            detail: 'o compositor encerrou com o sinal SIGSEGV',
          }),
        },
      );
      const render: RenderPreflight = await world.service.run();
      const data = await healthOf({ at: new Date().toISOString(), pid: 1, render });

      expect(data.worker.render?.details.compositor).toBe(
        'o compositor encerrou com o sinal SIGSEGV',
      );
      expect(data.worker.render?.details.templates).toContain('dist/cjs/core/index.js');
      const body = JSON.stringify(data);
      for (const leak of [templates, world.dir, '/app', '/opt', 'node_modules', 'Require stack']) {
        expect(body).not.toContain(leak);
      }
    });
  });
});
