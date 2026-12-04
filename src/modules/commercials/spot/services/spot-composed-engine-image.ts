import * as sharp from 'sharp';
import { characterCutoutFailed } from '../domain/spot-character-cutout-failed';
import { engineFigureOf } from '../domain/spot-character-cut';
import { composedEnginePlacement } from '../domain/spot-composed-engine-placement';
import { hexToRgb, McCutoutKeyColor } from '../../domain/mc-cutout-key';
import { ratioOfLabel } from '../domain/spot-model-facing';
import { nearestAspectRatio } from '../domain/spot-planner';
import { decideKey, readRaw } from '../../services/mc-body-tile-image';
import type { SpotComposedCharacter } from '../domain/spot-composed-character';

/** A imagem do motor no modo novo e o que o ingest precisa saber dela. */
export interface ComposedEngineImage {
  image: Buffer;
  width: number;
  height: number;
  aspectRatio: string | null;
  figureBox: { x: number; y: number; width: number; height: number };
  keyColor: McCutoutKeyColor;
}

/**
 * A imagem que a Hedra recebe no modo "Compor a peça" (change 61, D-17): a figura do enquadramento (inteira, ou cortada
 * na linha do busto e do meio corpo) sobre a cor-chave que as cores dela deixam (`decideKey`, #00B140 ou #0047BB), na
 * proporção aceita mais próxima do retângulo (`null` = a do retângulo), a 90 % da altura, centrada, com a base ou a linha
 * do corte na borda de baixo. Sem cor-chave segura não há imagem: nada é improvisado.
 */
export async function composedEngineImage(args: {
  cutout: Buffer;
  character: SpotComposedCharacter;
  aspectRatios: string[] | null;
}): Promise<ComposedEngineImage> {
  const { character, aspectRatios } = args;
  const whole = await readRaw(args.cutout);
  const figure = engineFigureOf(whole, character.framing, character.cutRatio);
  const key = (await decideKey({ ...figure, data: Buffer.from(figure.data) })).chosen;
  if (!key) throw characterCutoutFailed('CUTOUT_KEY_UNSAFE');
  const label =
    aspectRatios && aspectRatios.length > 0
      ? nearestAspectRatio(character.targetAspect, aspectRatios)
      : null;
  const { canvas, box } = composedEnginePlacement(
    figure,
    label ? ratioOfLabel(label) : character.targetAspect,
  );
  const [r, g, b] = hexToRgb(key);
  const body = await sharp(Buffer.from(figure.data), {
    raw: { width: figure.width, height: figure.height, channels: 4 },
  })
    .resize({ width: box.width, height: box.height, fit: 'fill' })
    .png()
    .toBuffer();
  const image = await sharp({ create: { ...canvas, channels: 3, background: { r, g, b } } })
    .composite([{ input: body, left: box.left, top: box.top }])
    .png()
    .toBuffer();
  return {
    image,
    ...canvas,
    aspectRatio: label,
    figureBox: { x: box.left, y: box.top, width: box.width, height: box.height },
    keyColor: key,
  };
}
