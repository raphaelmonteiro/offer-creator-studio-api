import * as fs from 'fs/promises';
import * as path from 'path';
import * as sharp from 'sharp';
import { ffmpeg } from '../../domain/__fixtures__/mc-ffmpeg-fixture.helpers';
import type { PxRect } from '../../spot-canvas/spot-canvas.geometry';

const solid = (rect: PxRect, rgb: { r: number; g: number; b: number }) => ({
  input: { create: { width: rect.w, height: rect.h, channels: 3 as const, background: rgb } },
  left: rect.x,
  top: rect.y,
});

/** PNG RGBA transparente de `size` com os retângulos opacos dados. */
const transparentPng = (
  size: { w: number; h: number },
  parts: Array<ReturnType<typeof solid>>,
): Promise<Buffer> =>
  sharp({
    create: {
      width: size.w,
      height: size.h,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite(parts)
    .png()
    .toBuffer();

/**
 * Mídias de teste do personagem no `SpotCanvas`: um WebM VP9 com alfa (1 s) com uma figura vermelha opaca em `figure`
 * sobre fundo transparente, o PNG do plano da frente com uma faixa azul em `band` (do tamanho do quadro `frame`) e um
 * MP4 opaco de 2 s (`flat.mp4`, `opaque`), o clipe de hoje, sem alfa: é a entrada do caso "clipe de hoje" de
 * `spot-canvas-character.pixels.spec.ts`, comparado com os quadros gravados no commit pai, por isso é gerado com uma
 * thread só. Gerados com ffmpeg real em `dir`, sem versionar nada.
 */
export async function buildClipMedia(
  dir: string,
  spec: {
    clip: { w: number; h: number };
    figure: PxRect;
    frame: { w: number; h: number };
    band: PxRect;
  },
): Promise<{ opaque: Buffer; alpha: Buffer; foreground: Buffer }> {
  const figurePng = path.join(dir, 'figure.png');
  await fs.writeFile(
    figurePng,
    await transparentPng(spec.clip, [solid(spec.figure, { r: 255, g: 0, b: 0 })]),
  );
  const alphaFile = path.join(dir, 'figure.webm');
  await ffmpeg([
    ...['-y', '-hide_banner', '-loglevel', 'error'],
    ...['-loop', '1', '-framerate', '30', '-t', '1', '-i', figurePng],
    ...['-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-auto-alt-ref', '0', alphaFile],
  ]);
  const flatPng = path.join(dir, 'flat.png');
  await sharp({
    create: { width: spec.clip.w, height: spec.clip.h, channels: 3, background: '#3366CC' },
  })
    .composite([solid(spec.figure, { r: 240, g: 200, b: 40 })])
    .png()
    .toFile(flatPng);
  const opaqueFile = path.join(dir, 'flat.mp4');
  await ffmpeg([
    ...['-y', '-hide_banner', '-loglevel', 'error'],
    ...['-loop', '1', '-framerate', '30', '-t', '2', '-i', flatPng],
    // uma thread só: os mesmos bytes a cada geração, para os quadros gravados do clipe de hoje baterem
    ...['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p'],
    ...['-threads', '1', '-x264-params', 'threads=1', opaqueFile],
  ]);
  return {
    opaque: await fs.readFile(opaqueFile),
    alpha: await fs.readFile(alphaFile),
    foreground: await transparentPng(spec.frame, [solid(spec.band, { r: 0, g: 0, b: 255 })]),
  };
}
