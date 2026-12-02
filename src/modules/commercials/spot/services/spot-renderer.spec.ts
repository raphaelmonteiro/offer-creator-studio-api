import { SPOT_VIDEO_ENCODE, SpotRendererService, loadSpotRemotionModules } from './spot-renderer';
import { SpotCanvasProps } from '../../spot-canvas/spot-canvas.props';

const props: SpotCanvasProps = {
  width: 320,
  height: 400,
  fps: 30,
  durationInFrames: 30,
  artSrc: 'http://x/a.png',
  clip: {
    src: 'http://x/c.mp4',
    region: { x: 0, y: 0, w: 160, h: 160 },
    placement: { x: 0, y: 0, w: 160, h: 160 },
    featherPx: 8,
    feather: { left: false, top: false, right: true, bottom: true },
  },
  audioSrc: 'http://x/a.mp3',
  layers: [],
  highlights: [],
  background: 'none',
  vignette: false,
};
const files = { art: '/a', clip: '/c', audio: '/m' };

describe('SpotRendererService', () => {
  it('mock: roda o grafo no ffmpeg e devolve o MP4 (MC_PIPELINE_PROVIDER=mock)', async () => {
    const ffmpeg = { run: jest.fn().mockResolvedValue(undefined) };
    const service = new SpotRendererService(ffmpeg as never);
    const result = await service.render({ props, files, outputPath: '/t/out.mp4' }, {
      MC_PIPELINE_PROVIDER: 'mock',
    } as never);
    expect(ffmpeg.run).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ outputPath: '/t/out.mp4', renderer: 'mock' });
  });

  it('B4: o render do spot pede crf 3 e quadros PNG (critério de 50 dB fora da região)', () => {
    expect(SPOT_VIDEO_ENCODE).toEqual({ crf: 3, imageFormat: 'png' });
  });

  it('props inválidas falham antes de abrir ffmpeg ou navegador', async () => {
    const ffmpeg = { run: jest.fn() };
    const service = new SpotRendererService(ffmpeg as never);
    await expect(
      service.render({ props: { ...props, audioSrc: '' }, files, outputPath: '/t/o.mp4' }),
    ).rejects.toMatchObject({ code: 'SPOT_CANVAS_PROPS_INVALID' });
    expect(ffmpeg.run).not.toHaveBeenCalled();
  });

  it('os pacotes do Remotion do backend e a entrada da composição carregam (dependência instalada)', async () => {
    const modules = await loadSpotRemotionModules({} as never);
    expect(modules.entryPoint).toMatch(/spot-canvas\/index\.ts$/);
    expect(modules.core.OFFER_CAROUSEL_COMPOSITION_ID).toBe('SpotCanvas');
    expect(typeof modules.bundler.bundle).toBe('function');
    expect(typeof modules.renderer.renderMedia).toBe('function');
  });
});
