import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { ffmpeg } from '../../domain/__fixtures__/mc-ffmpeg-fixture.helpers';
import type { PxRect } from '../../spot-canvas/spot-canvas.geometry';
import type { SpotCanvasProps } from '../../spot-canvas/spot-canvas.props';
import type { SpotMockFiles } from '../domain/spot-canvas-mock-graph';
import { startAssetServer, TestAssetServer } from './spot-canvas-assets.testutil';
import { buildClipMedia } from './spot-canvas-clip-media.testutil';
import { RawFrame, rawFrameOf } from './spot-canvas-raw-frame.testutil';
import { TEST_ART_SIZE, testArtPng } from './spot-canvas-test-art.testutil';

const { width: W, height: H } = TEST_ART_SIZE;

/** As medidas da cena de teste do personagem no `SpotCanvas` (quadro de 360 × 450 do `testArtPng`). */
export const SCENE = {
  full: { x: 0, y: 0, w: W, h: H } as PxRect,
  /** O clipe com alfa (WebM) e a figura vermelha opaca dentro dele; o resto é transparente. */
  clip: { w: 200, h: 300 },
  figure: { x: 40, y: 60, w: 120, h: 240 } as PxRect,
  /** Faixa azul do plano da frente: cobre a base do personagem. */
  band: { x: 0, y: 300, w: W, h: 150 } as PxRect,
  /** Caixa do personagem: 300 × 300 que passa 50 px da borda de baixo do quadro. */
  box: { x: 60, y: 200, w: 300, h: 300 } as PxRect,
  /** Onde a figura cai no quadro: o clipe 200 × 300 contido na caixa (escala 1), na base e no centro, cortado em 450. */
  expected: { x: 150, y: 260, w: 120, h: 190 } as PxRect,
  /** O quadro que os testes olham (o mock tem 60 quadros de 1 s). */
  probeFrame: 5,
};

export interface CharacterScene {
  dir: string;
  art: RawFrame;
  /** Arquivos locais para o render mock; o Remotion lê as mesmas mídias por `url`. */
  files: SpotMockFiles;
  /** Props sem clipe nem plano da frente (arte e áudio do servidor da cena). */
  baseProps: SpotCanvasProps;
  url(name: string): string;
  /** O personagem com alfa na caixa que passa da borda, com o que `extra` trocar. */
  characterProps(extra?: Partial<SpotCanvasProps>): SpotCanvasProps;
  close(): Promise<void>;
}

/** Os arquivos locais que o render mock lê: a arte, o plano da frente, um áudio de 2 s e o WebM que o `buildClipMedia` gravou. */
async function writeMockFiles(
  dir: string,
  art: Buffer,
  foreground: Buffer,
): Promise<SpotMockFiles> {
  const audio = path.join(dir, 'a.mp3');
  await ffmpeg([
    '-y',
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:duration=2',
    audio,
  ]);
  const files: SpotMockFiles = {
    art: path.join(dir, 'art.png'),
    clip: path.join(dir, 'figure.webm'),
    audio,
    foreground: path.join(dir, 'front.png'),
  };
  await fs.writeFile(files.art, art);
  await fs.writeFile(files.foreground as string, foreground);
  return files;
}

const sceneBaseProps = (url: (name: string) => string): SpotCanvasProps => ({
  width: W,
  height: H,
  fps: 30,
  durationInFrames: 60,
  artSrc: url('art.png'),
  clip: null,
  audioSrc: url('a.mp3'),
  layers: [],
  highlights: [],
  background: 'none',
  vignette: false,
});

const characterClip = (src: string): NonNullable<SpotCanvasProps['clip']> => ({
  src,
  region: SCENE.full,
  placement: SCENE.full,
  featherPx: 8,
  feather: { left: false, top: false, right: false, bottom: false },
  alpha: true,
  box: SCENE.box,
});

/** Gera as mídias com ffmpeg real, sobe o servidor delas e devolve a cena; `close` apaga e desliga tudo. */
export async function openCharacterScene(): Promise<CharacterScene> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'spot-canvas-character-'));
  const media = await buildClipMedia(dir, {
    clip: SCENE.clip,
    figure: SCENE.figure,
    frame: { w: W, h: H },
    band: SCENE.band,
  });
  const artPng = await testArtPng('art');
  const files = await writeMockFiles(dir, artPng, media.foreground);
  const assets: TestAssetServer = await startAssetServer({
    'art.png': artPng,
    'figure.webm': media.alpha,
    'flat.mp4': media.opaque,
    'front.png': media.foreground,
  });
  const url = (name: string) => `${assets.baseUrl}/${name}`;
  const baseProps = sceneBaseProps(url);
  return {
    dir,
    art: await rawFrameOf(artPng),
    files,
    baseProps,
    url,
    characterProps: (extra = {}) => ({
      ...baseProps,
      clip: characterClip(url('figure.webm')),
      ...extra,
    }),
    close: async () => {
      await assets.close();
      await fs.rm(dir, { recursive: true, force: true });
    },
  };
}
