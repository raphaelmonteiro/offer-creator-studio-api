import { RENDER_FORMATS, RenderFormat } from '../../shared/ffmpeg/render-preflight';
import { renderHeartbeat } from '../../shared/ffmpeg/render-heartbeat.testutil';
import { WorkerHeartbeat } from '../../shared/settings/worker-heartbeat.service';
import { realCommercialsReading } from './render-gate.testutil';

/** O heartbeat de um worker anterior à change 63: só os quatro ids antigos, tudo disponível. */
const oldWorkerHeartbeat = (): WorkerHeartbeat => ({
  at: new Date().toISOString(),
  pid: 1,
  render: {
    checkedAt: '2026-12-01T00:00:00.000Z',
    versions: { ffmpeg: '6.1.2', ffprobe: '6.1.2' },
    details: {},
    checks: ['ffmpeg', 'ffprobe', 'fonts', 'browser'].map((id) => ({ id, ok: true })) as never,
    formats: Object.fromEntries(
      RENDER_FORMATS.map((format) => [format, { available: true, missing: [] }]),
    ) as never,
  },
});

/** Spec render-preflight — "Recusa antes do gasto" (a regra do gate; os quatro serviços do spot a chamam). */
describe('CommercialsService.assertRenderAvailable — o spot e o que o worker publicou', () => {
  it('mensagem com o que falta: nomeia o formato e os ids, na ordem da matriz', async () => {
    const service = realCommercialsReading(
      renderHeartbeat({
        remotion: '@remotion/bundler: não encontrado',
        compositor: 'não verificado: pacotes do Remotion ausentes',
      }),
    );
    const refused = await service.assertRenderAvailable('spot').catch((err) => err);
    expect(refused.getStatus()).toBe(422);
    expect(refused.getResponse()).toEqual({
      code: 'RENDER_UNAVAILABLE',
      message:
        'O worker não tem o necessário para renderizar o formato "spot": remotion, compositor',
      details: {
        format: 'spot',
        missing: ['remotion', 'compositor'],
        details: {
          remotion: '@remotion/bundler: não encontrado',
          compositor: 'não verificado: pacotes do Remotion ausentes',
        },
        checkedAt: '2026-12-08T00:00:00.000Z',
      },
    });
  });

  it('o pacote de templates ausente recusa o carrossel e a peça, e o spot segue', async () => {
    const service = realCommercialsReading(
      renderHeartbeat({ templates: '@chroma/video-templates: não encontrado' }),
    );
    for (const format of ['offer_carousel', 'offer_piece'] as const) {
      await expect(service.assertRenderAvailable(format)).rejects.toMatchObject({
        response: { code: 'RENDER_UNAVAILABLE', details: { missing: ['templates'] } },
      });
    }
    await expect(service.assertRenderAvailable('spot')).resolves.toBeUndefined();
  });

  it('worker completo: nenhum formato é recusado', async () => {
    const service = realCommercialsReading(renderHeartbeat());
    for (const format of RENDER_FORMATS) {
      await expect(service.assertRenderAvailable(format as RenderFormat)).resolves.toBeUndefined();
    }
  });

  it('preflight desconhecido: sem batimento ou batimento sem o recorte render não bloqueia', async () => {
    await expect(
      realCommercialsReading(null).assertRenderAvailable('spot'),
    ).resolves.toBeUndefined();
    const withoutRender: WorkerHeartbeat = { at: new Date().toISOString(), pid: 1 };
    await expect(
      realCommercialsReading(withoutRender).assertRenderAvailable('spot'),
    ).resolves.toBeUndefined();
  });

  it('worker antigo, sem os ids novos: a API lê o formats como foi publicado e não bloqueia', async () => {
    const service = realCommercialsReading(oldWorkerHeartbeat());
    for (const format of ['spot', 'offer_carousel', 'offer_piece'] as const) {
      await expect(service.assertRenderAvailable(format)).resolves.toBeUndefined();
    }
  });
});
