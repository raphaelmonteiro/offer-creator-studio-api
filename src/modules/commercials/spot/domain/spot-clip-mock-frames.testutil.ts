import { planTalkConform } from '../../domain/mc-talk-conform-graph';
import type { MockClipGeometry } from './spot-clip-mock-geometry';
import type { GrayImage } from './spot-window';

/** Quadros por clipe que o ingest mede (`MOTION_FRAMES`). */
const FRAMES = 8;
const BACKGROUND_LUMA = 128;
const RECT_LUMA = 255;

/** O quadro do clipe falso em `t` s, em tons de cinza, com o retângulo onde o `overlay` o põe (x inteiro, truncado). */
function mockFrameAt(geometry: MockClipGeometry, seconds: number): GrayImage {
  const { width, height, rect, left, amplitude, top } = geometry;
  const data = new Uint8Array(width * height).fill(BACKGROUND_LUMA);
  const x0 = Math.trunc(left + amplitude * Math.sin(seconds * 3));
  for (let y = top; y < Math.min(height, top + rect.height); y += 1) {
    data.fill(RECT_LUMA, y * width + Math.max(0, x0), y * width + Math.min(width, x0 + rect.width));
  }
  return { data, width, height };
}

/** Recorte centralizado de `image` (o `crop` do plano de `conform`), linha a linha. */
function cropped(image: GrayImage, crop: { width: number; height: number; x: number; y: number }) {
  const data = new Uint8Array(crop.width * crop.height);
  for (let y = 0; y < crop.height; y += 1) {
    const from = (crop.y + y) * image.width + crop.x;
    data.set(image.data.subarray(from, from + crop.width), y * crop.width);
  }
  return { data, width: crop.width, height: crop.height };
}

/**
 * Os 8 quadros que o ingest mede do clipe falso de `geometry` depois do `conform` para a imagem `tile` que o motor recebeu
 * (o corte de `planTalkConform`, o mesmo do ingest), de um clipe de `seconds` s com os quadros espaçados como em
 * `extractGrayFrames`. `crop` devolve o corte aplicado (`null` = nenhum).
 */
export function conformedMockFrames(
  geometry: MockClipGeometry,
  tile: { width: number; height: number },
  seconds = 2,
): { frames: GrayImage[]; crop: ReturnType<typeof planTalkConform>['crop'] } {
  const { crop } = planTalkConform({
    videoMs: seconds * 1000,
    audioMs: seconds * 1000,
    videoWidth: geometry.width,
    videoHeight: geometry.height,
    tileWidth: tile.width,
    tileHeight: tile.height,
  });
  const frames = Array.from({ length: FRAMES }, (_, i) => {
    const frame = mockFrameAt(geometry, (i * seconds) / FRAMES);
    return crop ? cropped(frame, crop) : frame;
  });
  return { frames, crop };
}
