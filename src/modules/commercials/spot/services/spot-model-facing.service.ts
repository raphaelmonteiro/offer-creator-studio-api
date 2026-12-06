import { Injectable } from '@nestjs/common';
import * as sharp from 'sharp';
import {
  boxToPixels,
  coveredPixelBoxes,
  extendedCanvas,
  medianBorderColor,
  PxBox,
  ratioOfLabel,
  RawImage,
} from '../domain/spot-model-facing';
import { SpotDocument } from '../domain/spot-document';
import { SpotRuleError } from '../domain/spot-errors';
import type { McCutoutKeyColor } from '../../domain/mc-cutout-key';
import { nearestAspectRatio } from '../domain/spot-planner';
import type { SpotComposedCharacter } from '../domain/spot-composed-character';
import { characterCutoutFailed } from '../domain/spot-character-cutout-failed';
import { composedEngineImage } from './spot-composed-engine-image';

export interface ModelFacingInput {
  /** Arte original (a imagem rasterizada, intocada). */
  art: Buffer;
  document: SpotDocument;
  /** Razões que o motor aceita (`null` = o motor escolhe pela imagem). */
  aspectRatios: string[] | null;
  /**
   * Corpo do personagem com alfa (RGBA), só para `contextSource: 'composite'`. Quem chama o
   * obtém da vista mestre (`mc-body-tile`); sem ele o `composite` é recusado, nunca improvisado.
   */
  characterCutout?: Buffer;
  /**
   * Modo "Compor a peça" (change 61, D-17): a imagem do motor é a figura do enquadramento (`characterCutout`, a figura
   * inteira) sobre a cor-chave, na janela do motor (`composedEngineWindow`, task 1.22 da 62: a razão de `aspectRatios` mais
   * estreita que deixa 20 % de folga de cada lado); `art` e `document` não entram.
   * Sem ele, a entrada é a de hoje.
   * Sem `characterCutout`, ou sem cor-chave segura, lança `SPOT_CHARACTER_CUTOUT_FAILED` antes de qualquer chamada ao motor.
   */
  composedCharacter?: SpotComposedCharacter;
}

export interface ModelFacingResult {
  image: Buffer;
  width: number;
  height: number;
  /** Razão enviada ao motor (a suportada mais próxima da região; no modo composto, a da janela do motor), `null` quando o motor não tem o campo. */
  aspectRatio: string | null;
  /** Blocos cobertos (+4 px) trocados por cor lisa; vazio em `over_art`. */
  maskedBoxes: PxBox[];
  /** Só com `composedCharacter`: a caixa da figura na imagem enviada, em px. */
  figureBox?: { x: number; y: number; width: number; height: number };
  /** Só com `composedCharacter`: a cor do fundo, que o ingest remove do clipe. */
  keyColor?: McCutoutKeyColor;
}

const FLAT = (rgb: [number, number, number]) => ({ r: rgb[0], g: rgb[1], b: rgb[2] });

/**
 * Entrada do motor ("model-facing", design 10.6): o que o modelo VÊ. Nunca carrega preço, nome,
 * foto de produto, logo nem texto da arte:
 * - `over_art`: recorte da região (por construção sem bloco coberto, 10.5), estendido por
 *   preenchimento sintético (cor mediana da borda) até a razão suportada;
 * - `full_frame`: a arte inteira com TODO bloco coberto (+4 px) trocado por cor lisa.
 * `art_as_is` usa os pixels como estão (a arte já traz o personagem); `composite` desenha o corpo.
 */
@Injectable()
export class SpotModelFacingService {
  async build(input: ModelFacingInput): Promise<ModelFacingResult> {
    if (input.composedCharacter) return this.composed(input, input.composedCharacter);
    if (input.document.contextSource === 'composite' && !input.characterCutout) {
      throw new SpotRuleError(
        'SPOT_CHARACTER_CUTOUT_FAILED',
        'Não foi possível recortar o personagem para compor sobre a arte.',
      );
    }
    return input.document.mode === 'full_frame' ? this.fullFrame(input) : this.overArt(input);
  }

  private async composed(
    input: ModelFacingInput,
    character: SpotComposedCharacter,
  ): Promise<ModelFacingResult> {
    if (!input.characterCutout) throw characterCutoutFailed('NO_CUTOUT');
    const result = await composedEngineImage({
      cutout: input.characterCutout,
      character,
      aspectRatios: input.aspectRatios,
    });
    return { ...result, maskedBoxes: [] };
  }

  private async overArt(input: ModelFacingInput): Promise<ModelFacingResult> {
    const { document } = input;
    const box = boxToPixels(document.region, document.art);
    const crop = await sharp(input.art).extract(box).removeAlpha().toBuffer();
    const color = medianBorderColor(await this.raw(crop));
    const label = this.pickRatio(box, input.aspectRatios);
    const canvas = extendedCanvas(box, label ? ratioOfLabel(label) : null);
    const layers = [{ input: crop, left: canvas.left, top: canvas.top }];
    if (document.contextSource === 'composite' && input.characterCutout) {
      layers.push(await this.characterLayer(input.characterCutout, box, canvas));
    }
    const image = await sharp({
      create: { width: canvas.width, height: canvas.height, channels: 3, background: FLAT(color) },
    })
      .composite(layers)
      .png()
      .toBuffer();
    return {
      image,
      width: canvas.width,
      height: canvas.height,
      aspectRatio: label,
      maskedBoxes: [],
    };
  }

  private async fullFrame(input: ModelFacingInput): Promise<ModelFacingResult> {
    const { document } = input;
    const base = await sharp(input.art).removeAlpha().toBuffer();
    const raw = await this.raw(base);
    const boxes = coveredPixelBoxes(document.coverage.regions, document.art);
    // as cores saem da arte ORIGINAL (não da já mascarada): blocos vizinhos não se contaminam
    const layers = await Promise.all(
      boxes.map(async (box) => ({
        input: await sharp({
          create: {
            width: box.width,
            height: box.height,
            channels: 3,
            background: FLAT(medianBorderColor(raw, box)),
          },
        })
          .png()
          .toBuffer(),
        left: box.left,
        top: box.top,
      })),
    );
    const region = boxToPixels(document.region, document.art);
    if (document.contextSource === 'composite' && input.characterCutout) {
      layers.push(await this.characterLayer(input.characterCutout, region, { left: 0, top: 0 }));
    }
    const image = await sharp(base).composite(layers).png().toBuffer();
    const label = this.pickRatio({ width: raw.width, height: raw.height }, input.aspectRatios);
    return { image, width: raw.width, height: raw.height, aspectRatio: label, maskedBoxes: boxes };
  }

  private pickRatio(size: { width: number; height: number }, supported: string[] | null) {
    return supported && supported.length > 0
      ? nearestAspectRatio(size.width / size.height, supported)
      : null;
  }

  /** Corpo encostado na base da região, altura de 90 % dela (design 10.6). */
  private async characterLayer(
    cutout: Buffer,
    region: { width: number; height: number },
    offset: { left: number; top: number },
  ) {
    const targetH = Math.round(region.height * 0.9);
    const body = await sharp(cutout)
      .resize({ height: targetH, width: region.width, fit: 'inside' })
      .png()
      .toBuffer();
    const meta = await sharp(body).metadata();
    return {
      input: body,
      left: offset.left + Math.round((region.width - (meta.width ?? region.width)) / 2),
      top: offset.top + region.height - (meta.height ?? targetH),
    };
  }

  private async raw(png: Buffer): Promise<RawImage> {
    const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height, channels: info.channels };
  }
}
