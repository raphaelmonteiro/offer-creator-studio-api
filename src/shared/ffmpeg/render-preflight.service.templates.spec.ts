import * as fs from 'fs';
import * as path from 'path';
import { NOT_REQUIRED_WITH_MOCK } from './render-preflight.service';
import { preflightWorld, PreflightWorld } from './render-preflight.testutil';
import { videoTemplatesPackage } from './video-templates-package.testutil';

/** Spec render-preflight — "Pacote de templates conferido pelo worker". */
describe('RenderPreflightService — requisito templates', () => {
  let world: PreflightWorld;
  const dirs: string[] = [];
  const packageDir = (options?: Parameters<typeof videoTemplatesPackage>[0]) => {
    const dir = videoTemplatesPackage(options);
    dirs.push(dir);
    return dir;
  };
  const run = (dir: string, extraEnv: Record<string, string> = {}) => {
    world = preflightWorld({ MC_VIDEO_TEMPLATES_DIR: dir, ...extraEnv });
    return world.service.run();
  };

  afterEach(() => {
    world?.cleanup();
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  });

  it('pacote completo: templates passa e não há entrada em details.templates', async () => {
    const preflight = await run(packageDir());
    expect(preflight.checks.find((c) => c.id === 'templates')).toMatchObject({
      ok: true,
      version: '9.9.9',
    });
    expect(preflight.details.templates).toBeUndefined();
    expect(preflight.formats.offer_piece.missing).not.toContain('templates');
    expect(preflight.formats.offer_carousel.missing).not.toContain('templates');
  });

  it('pacote ausente (pasta sem package.json): templates falha e carrossel e peça saem', async () => {
    const dir = packageDir();
    fs.rmSync(path.join(dir, 'package.json'));
    const preflight = await run(dir);
    expect(preflight.details.templates).toBe('@chroma/video-templates: não encontrado');
    expect(preflight.formats.offer_carousel.missing).toContain('templates');
    expect(preflight.formats.offer_piece.missing).toContain('templates');
  });

  it('sem a compilação do núcleo: o motivo diz qual arquivo falta, só o caminho dentro do pacote', async () => {
    const dir = packageDir({ core: null });
    const preflight = await run(dir);
    expect(preflight.details.templates).toBe(
      '@chroma/video-templates: sem o núcleo compilado (dist/cjs/core/index.js)',
    );
    expect(preflight.details.templates).not.toContain(dir);
  });

  it('entrada do bundle que o package.json aponta e não existe: sem a entrada do bundle', async () => {
    const preflight = await run(packageDir({ remotionEntry: 'src/outra.ts', entry: false }));
    expect(preflight.details.templates).toBe('@chroma/video-templates: sem a entrada do bundle');
  });

  it('sem a chave remotionEntry a entrada é src/index.ts, e a ausência dela falha igual', async () => {
    const preflight = await run(packageDir({ entry: false }));
    expect(preflight.details.templates).toBe('@chroma/video-templates: sem a entrada do bundle');
  });

  it('núcleo que lança ao carregar: templates falha sem o texto do erro e o worker segue de pé', async () => {
    const preflight = await run(
      packageDir({ core: "throw new Error('segredo em /home/operador/chave');" }),
    );
    expect(preflight.details.templates).toBe('@chroma/video-templates: o núcleo não carregou');
    expect(JSON.stringify(preflight)).not.toContain('segredo');
    expect(preflight.formats.scenes.available).toBe(true);
  });

  it('núcleo que não responde no limite conta como não carregado', async () => {
    const dir = packageDir();
    world = preflightWorld(
      { MC_VIDEO_TEMPLATES_DIR: dir },
      {
        runProof: async () => ({
          code: null,
          signal: 'SIGKILL',
          timedOut: true,
          stdout: '',
          stderr: '',
        }),
      },
    );
    const preflight = await world.service.run();
    expect(preflight.details.templates).toBe('@chroma/video-templates: o núcleo não carregou');
  });

  it('remotion que o pacote não enxerga: o motivo nomeia o pacote do Remotion que falta', async () => {
    const preflight = await run(packageDir({ remotion: ['bundler'] }));
    expect(preflight.details.templates).toBe(
      '@remotion/renderer: não encontrado a partir do pacote',
    );
    const noBundler = await run(packageDir({ remotion: [] }));
    expect(noBundler.details.templates).toBe(
      '@remotion/bundler: não encontrado a partir do pacote',
    );
  });

  it('caminho relativo vale a partir do diretório de boot, como no carregador', async () => {
    const dir = packageDir();
    const preflight = await run(path.relative(process.cwd(), dir));
    expect(preflight.details.templates).toBeUndefined();
    expect(preflight.checks.find((c) => c.id === 'templates')?.ok).toBe(true);
  });

  it('o spot não depende do pacote: com templates falhando, o spot não perde vaga por ele', async () => {
    const dir = packageDir();
    fs.rmSync(path.join(dir, 'package.json'));
    const preflight = await run(dir);
    expect(preflight.formats.spot.missing).not.toContain('templates');
  });

  it('renderizador mock não exige o pacote: passa com a nota mesmo com a pasta vazia', async () => {
    const dir = packageDir();
    fs.rmSync(path.join(dir, 'package.json'));
    const preflight = await run(dir, { MC_PIPELINE_PROVIDER: 'mock' });
    expect(preflight.checks.find((c) => c.id === 'templates')).toMatchObject({
      ok: true,
      version: NOT_REQUIRED_WITH_MOCK,
    });
    expect(preflight.details.templates).toBeUndefined();
  });
});
