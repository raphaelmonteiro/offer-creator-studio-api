import type { SpotCharacterFigure } from '../domain/spot-character-figure';

/** Resposta de `GET /commercials/spots/compose/character-cutout`: a figura recortada e as medidas dela (D-12). */
export interface SpotCharacterCutoutView extends SpotCharacterFigure {
  kitId: string;
  bibleVersion: number;
  url: string;
}

export function characterCutoutView(
  kitId: string,
  bibleVersion: number,
  url: string,
  figure: SpotCharacterFigure,
): SpotCharacterCutoutView {
  return {
    kitId,
    bibleVersion,
    url,
    width: figure.width,
    height: figure.height,
    neckRatio: figure.neckRatio,
    face: figure.face,
    defaults: figure.defaults,
    cutRange: figure.cutRange,
    bands: figure.bands,
  };
}
