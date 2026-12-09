import { realCommercialsReading } from '../../render-gate.testutil';
import { renderHeartbeat } from '../../../../shared/ffmpeg/render-heartbeat.testutil';
import { httpFailure, USER } from './spot-compose-draft.testutil';
import { validRequest, videoWorld } from './spot-compose-video.testutil';

/** Spec render-preflight — "Recusa antes do gasto", criação do vídeo composto. */
describe('SpotComposeVideoService — o render do worker antes de gravar', () => {
  it('worker sem o Remotion: 422 RENDER_UNAVAILABLE com o que falta, nada gravado e nenhum provedor chamado', async () => {
    const world = await videoWorld();
    const real = realCommercialsReading(
      renderHeartbeat({ remotion: '@remotion/bundler: não encontrado' }),
    );
    world.commercials.assertRenderAvailable.mockImplementation(() =>
      real.assertRenderAvailable('spot'),
    );

    const refused = await httpFailure(
      world.service.create(USER, world.id, await validRequest(world), world.config),
    );

    expect(refused).toMatchObject({
      status: 422,
      body: {
        code: 'RENDER_UNAVAILABLE',
        details: {
          format: 'spot',
          missing: ['remotion'],
          details: { remotion: '@remotion/bundler: não encontrado' },
        },
      },
    });
    expect(world.rows).toEqual({ spots: [], versions: [], assets: [], events: [] });
    expect(world.storage.saveFile).not.toHaveBeenCalled();
    expect(world.resolve).not.toHaveBeenCalled();
  });

  it('worker sem o compositor: a mesma recusa, com missing compositor', async () => {
    const world = await videoWorld();
    const real = realCommercialsReading(
      renderHeartbeat({ compositor: 'o compositor encerrou com o sinal SIGSEGV' }),
    );
    world.commercials.assertRenderAvailable.mockImplementation(() =>
      real.assertRenderAvailable('spot'),
    );
    const refused = await httpFailure(
      world.service.create(USER, world.id, await validRequest(world), world.config),
    );
    expect(refused).toMatchObject({ status: 422, body: { details: { missing: ['compositor'] } } });
    expect(world.rows.spots).toEqual([]);
  });
});
