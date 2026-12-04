import { startAssetServer, TestAssetServer } from './spot-canvas-assets.testutil';
import { openSpotCanvasStills, SpotCanvasStills } from './spot-canvas-stills.testutil';
import { testArtPng } from './spot-canvas-test-art.testutil';

export interface PixelRig {
  /** URLs das mídias de teste: a arte, a arte achatada (outra imagem), a imagem da camada e o áudio (404, o quadro parado não o lê). */
  urls: { art: string; flat: string; layerImage: string; audio: string };
  stills: SpotCanvasStills;
  close(): Promise<void>;
}

/** Servidor das mídias de teste e render Remotion aberto com o Chromium `browser` (só no container do backend). */
export async function openPixelRig(browser: string): Promise<PixelRig> {
  const assets: TestAssetServer = await startAssetServer({
    'art.png': await testArtPng('art'),
    'flat.png': await testArtPng('flat'),
    'layer.png': await testArtPng('layer'),
  });
  const stills = openSpotCanvasStills({ ...process.env, MC_RENDER_BROWSER: browser });
  const at = (name: string) => `${assets.baseUrl}/${name}`;
  return {
    urls: {
      art: at('art.png'),
      flat: at('flat.png'),
      layerImage: at('layer.png'),
      audio: at('audio.wav'),
    },
    stills,
    close: async () => {
      await stills.close();
      await assets.close();
    },
  };
}
