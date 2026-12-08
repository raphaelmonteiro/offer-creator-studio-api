import * as fs from 'fs';
import { proveRemotionCompositor } from './prove-remotion-compositor';
import { RenderPreflightProbes } from './render-preflight-probes';
import { NOT_REQUIRED_WITH_MOCK } from './render-preflight.service';
import { preflightWorld, PreflightWorld } from './render-preflight.testutil';
import { videoTemplatesPackage } from './video-templates-package.testutil';

const FOUND = { ok: true, bundler: '/b', renderer: '/r' };

/** Spec render-preflight — "Compositor do Remotion provado no worker" e "Requisitos de render por formato". */
describe('RenderPreflightService — requisito compositor', () => {
  let world: PreflightWorld;
  const dirs: string[] = [];
  const setup = (
    extraEnv: Record<string, string> = {},
    probes: Partial<RenderPreflightProbes> = {},
  ) => {
    const templates = videoTemplatesPackage();
    dirs.push(templates);
    world = preflightWorld(
      { MC_VIDEO_TEMPLATES_DIR: templates, ...extraEnv },
      { resolveRemotion: () => FOUND, ...probes },
    );
    return world.service.run();
  };

  afterEach(() => {
    world?.cleanup();
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  });

  it('worker completo: os sete requisitos passam e os cinco formatos ficam disponíveis', async () => {
    const preflight = await setup();
    expect(preflight.checks.map((c) => [c.id, c.ok])).toEqual(
      ['ffmpeg', 'ffprobe', 'fonts', 'browser', 'remotion', 'compositor', 'templates'].map((id) => [
        id,
        true,
      ]),
    );
    for (const format of Object.values(preflight.formats)) {
      expect(format).toEqual({ available: true, missing: [] });
    }
    expect(preflight.details).toEqual({});
  });

  it('compositor que roda: passa e a prova recebe o ffmpeg do worker, o renderer resolvido e o limite de 20 s', async () => {
    const proveCompositor = jest.fn(async () => ({ ok: true }));
    const preflight = await setup({}, { proveCompositor });
    expect(preflight.checks.find((c) => c.id === 'compositor')?.ok).toBe(true);
    expect(proveCompositor).toHaveBeenCalledTimes(1);
    expect(proveCompositor).toHaveBeenCalledWith(
      expect.objectContaining({
        ffmpegBin: world.tool,
        rendererPath: '/r',
        timeoutMs: 20_000,
        cwd: process.cwd(),
      }),
    );
  });

  it('compositor que cai com SIGSEGV (musl): o spot e o carrossel saem, a peça segue', async () => {
    const preflight = await setup(
      {},
      {
        proveCompositor: async () => ({
          ok: false,
          detail: 'o compositor encerrou com o sinal SIGSEGV',
        }),
      },
    );
    expect(preflight.details.compositor).toBe('o compositor encerrou com o sinal SIGSEGV');
    expect(preflight.formats.spot).toEqual({ available: false, missing: ['compositor'] });
    expect(preflight.formats.offer_carousel).toEqual({ available: false, missing: ['compositor'] });
    expect(preflight.formats.offer_piece).toEqual({ available: true, missing: [] });
    expect(preflight.formats.scenes.available).toBe(true);
    expect(preflight.formats.talking_art.available).toBe(true);
  });

  it('sem ffmpeg: a prova não começa e o motivo diz que falta o ffmpeg', async () => {
    const proveCompositor = jest.fn(async () => ({ ok: true }));
    const preflight = await setup({ FFMPEG_PATH: '/nao/existe/ffmpeg' }, { proveCompositor });
    expect(preflight.details.compositor).toBe('sem ffmpeg para gerar o MP4 de prova');
    expect(proveCompositor).not.toHaveBeenCalled();
  });

  it('pacotes do Remotion ausentes: a prova não começa e o compositor não passa', async () => {
    const proveCompositor = jest.fn(async () => ({ ok: true }));
    const preflight = await setup(
      {},
      {
        proveCompositor,
        resolveRemotion: () => ({
          ok: false,
          pkg: '@remotion/bundler',
          reason: '@remotion/bundler: não encontrado',
        }),
      },
    );
    expect(preflight.details.compositor).toBe('não verificado: pacotes do Remotion ausentes');
    expect(preflight.details.remotion).toBe('@remotion/bundler: não encontrado');
    expect(preflight.formats.spot.missing).toEqual(['remotion', 'compositor']);
    expect(proveCompositor).not.toHaveBeenCalled();
  });

  it('renderizador mock não exige o compositor: passa com a nota e a prova não roda', async () => {
    const proveCompositor = jest.fn(async () => ({ ok: false, detail: 'não deveria rodar' }));
    const preflight = await setup({ MC_PIPELINE_PROVIDER: 'mock' }, { proveCompositor });
    expect(preflight.checks.find((c) => c.id === 'compositor')).toMatchObject({
      ok: true,
      version: NOT_REQUIRED_WITH_MOCK,
    });
    expect(preflight.formats.spot).toEqual({ available: true, missing: [] });
    expect(proveCompositor).not.toHaveBeenCalled();
  });

  it('prova que estoura o limite: o motivo chega ao details e o preflight conclui', async () => {
    const preflight = await setup(
      {},
      { proveCompositor: async () => ({ ok: false, detail: 'sem resposta em 20 s' }) },
    );
    expect(preflight.details.compositor).toBe('sem resposta em 20 s');
    expect(preflight.formats.scenes.available).toBe(true);
  });

  it('filho da prova que morre com write EPIPE: vira motivo e o preflight conclui', async () => {
    const preflight = await setup(
      {},
      {
        // a prova real, com o executor simulado: o ffmpeg falso grava o MP4 e o filho do Remotion morre
        proveCompositor: proveRemotionCompositor,
        runProof: async (command, args) => {
          const isFfmpeg = command === world.tool;
          if (isFfmpeg) fs.writeFileSync(args[args.length - 1], 'mp4');
          return {
            code: isFfmpeg ? 0 : 1,
            signal: null,
            timedOut: false,
            stdout: '',
            stderr: isFfmpeg ? '' : 'Error: write EPIPE',
          };
        },
      },
    );
    expect(preflight.details.compositor).toBe('o compositor saiu com código 1');
    expect(preflight.formats.scenes.available).toBe(true);
  });
});
