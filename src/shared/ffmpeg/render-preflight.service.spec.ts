import { Logger } from '@nestjs/common';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { NOT_REQUIRED_WITH_MOCK } from './render-preflight.service';
import { preflightWorld, PreflightWorld } from './render-preflight.testutil';
import { RemotionPackagesResolution, resolveRemotionPackages } from './resolve-remotion-packages';

const found: RemotionPackagesResolution = { ok: true, bundler: '/b', renderer: '/r' };
const notFound = (pkg: '@remotion/bundler' | '@remotion/renderer'): RemotionPackagesResolution => ({
  ok: false,
  pkg,
  reason: `${pkg}: não encontrado`,
});

/** Spec render-preflight — "Pacotes do Remotion conferidos pelo worker". */
describe('RenderPreflightService — requisito remotion', () => {
  let world: PreflightWorld;
  afterEach(() => world?.cleanup());

  const checkOf = (preflight: { checks: Array<{ id: string }> }, id: string) =>
    preflight.checks.find((c) => c.id === id);

  it('pacotes presentes: remotion passa e não há entrada em details.remotion', async () => {
    world = preflightWorld({}, { resolveRemotion: () => found });
    const preflight = await world.service.run();
    expect(checkOf(preflight, 'remotion')).toMatchObject({ id: 'remotion', ok: true });
    expect(preflight.details.remotion).toBeUndefined();
    expect(preflight.formats.spot.missing).not.toContain('remotion');
  });

  it('a resolução parte da raiz do backend (o diretório de boot), como o carregador do spot', async () => {
    const resolveRemotion = jest.fn(() => found);
    world = preflightWorld({}, { resolveRemotion });
    await world.service.run();
    expect(resolveRemotion).toHaveBeenCalledWith(process.cwd());
  });

  it('bundler ausente (o worker Alpine do compose): remotion falha com o motivo e o spot sai', async () => {
    world = preflightWorld({}, { resolveRemotion: () => notFound('@remotion/bundler') });
    const preflight = await world.service.run();
    expect(preflight.details.remotion).toBe('@remotion/bundler: não encontrado');
    expect(preflight.formats.spot.available).toBe(false);
    expect(preflight.formats.spot.missing).toContain('remotion');
    expect(preflight.formats.scenes).toEqual({ available: true, missing: [] });
    expect(preflight.formats.talking_art).toEqual({ available: true, missing: [] });
  });

  it('só o renderer ausente: o motivo nomeia o renderer', async () => {
    world = preflightWorld({}, { resolveRemotion: () => notFound('@remotion/renderer') });
    const preflight = await world.service.run();
    expect(preflight.details.remotion).toBe('@remotion/renderer: não encontrado');
  });

  it('motivo sem caminho nem pilha: a falha real do Node não vaza para o details', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sem-remotion-'));
    fs.writeFileSync(path.join(root, 'package.json'), '{}');
    try {
      world = preflightWorld({}, { resolveRemotion: () => resolveRemotionPackages(root) });
      const preflight = await world.service.run();
      const reason = preflight.details.remotion ?? '';
      expect(reason).toBe('@remotion/bundler: não encontrado');
      expect(reason).not.toContain(root);
      expect(reason).not.toContain('Require stack');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('renderizador mock (provedor mock) não exige o Remotion: passa com a nota e não bloqueia o spot', async () => {
    const resolveRemotion = jest.fn(() => notFound('@remotion/bundler'));
    world = preflightWorld({ MC_PIPELINE_PROVIDER: 'mock' }, { resolveRemotion });
    const preflight = await world.service.run();
    expect(checkOf(preflight, 'remotion')).toMatchObject({
      ok: true,
      version: NOT_REQUIRED_WITH_MOCK,
    });
    expect(preflight.details.remotion).toBeUndefined();
    expect(preflight.formats.spot.missing).not.toContain('remotion');
    expect(resolveRemotion).not.toHaveBeenCalled();
  });

  it('MC_CAROUSEL_RENDERER=mock com o provedor real também dispensa o Remotion', async () => {
    world = preflightWorld(
      { MC_CAROUSEL_RENDERER: 'mock' },
      { resolveRemotion: () => notFound('@remotion/bundler') },
    );
    const preflight = await world.service.run();
    expect(checkOf(preflight, 'remotion')).toMatchObject({ ok: true });
    expect(preflight.formats.spot.missing).not.toContain('remotion');
  });

  it('Remotion forçado com o provedor mock: remotion falha e o spot sai', async () => {
    world = preflightWorld(
      { MC_PIPELINE_PROVIDER: 'mock', MC_CAROUSEL_RENDERER: 'remotion' },
      { resolveRemotion: () => notFound('@remotion/bundler') },
    );
    const preflight = await world.service.run();
    expect(preflight.details.remotion).toBe('@remotion/bundler: não encontrado');
    expect(preflight.formats.spot.available).toBe(false);
  });

  it('o log de pendências lista o id novo com o motivo', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    try {
      world = preflightWorld({}, { resolveRemotion: () => notFound('@remotion/bundler') });
      await world.service.run();
      const line = warn.mock.calls.map((c) => String(c[0])).find((l) => l.includes('pendências'));
      expect(line).toContain('Preflight de render com pendências');
      expect(line).toContain('remotion (@remotion/bundler: não encontrado)');
    } finally {
      warn.mockRestore();
    }
  });
});
