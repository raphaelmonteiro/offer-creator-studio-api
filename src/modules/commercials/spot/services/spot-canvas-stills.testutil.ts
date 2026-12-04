import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { RemotionCarouselRenderer } from '../../services/mc-carousel-renderer';
import { SPOT_CANVAS_ID } from '../../spot-canvas/spot-canvas.geometry';
import { SpotCanvasProps } from '../../spot-canvas/spot-canvas.props';
import { loadSpotRemotionModules } from './spot-renderer';

export interface SpotCanvasStills {
  /** PNG do quadro `frame` da composição com as props dadas. */
  render(props: SpotCanvasProps, frame: number): Promise<Buffer>;
  close(): Promise<void>;
}

/**
 * Abre o render Remotion de verdade (o mesmo bundle e navegador do worker: `RemotionCarouselRenderer`
 * com `loadSpotRemotionModules`) para tirar quadros parados do `SpotCanvas`. Precisa de
 * `MC_RENDER_BROWSER` em `env` (o Chromium do container do backend).
 */
export function openSpotCanvasStills(env: NodeJS.ProcessEnv): SpotCanvasStills {
  const carousel = new RemotionCarouselRenderer<SpotCanvasProps>(env, loadSpotRemotionModules);
  return {
    async render(props, frame) {
      const { modules, serveUrl, browser } = await carousel.runtime();
      const common = {
        serveUrl,
        inputProps: props,
        puppeteerInstance: browser,
        browserExecutable: env.MC_RENDER_BROWSER,
      };
      const composition = await modules.renderer.selectComposition({
        ...common,
        id: SPOT_CANVAS_ID,
      });
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'spot-canvas-still-'));
      try {
        const output = path.join(dir, 'frame.png');
        await modules.renderer.renderStill({
          ...common,
          composition,
          output,
          frame,
          imageFormat: 'png',
        });
        return await fs.readFile(output);
      } finally {
        await fs.rm(dir, { recursive: true, force: true });
      }
    },
    close: () => carousel.dispose(),
  };
}
