import type { FigureBand } from './spot-character-figure';
import type { SpotComposeRect } from './spot-compose-descriptor';

/** O recorte do personagem que deu certo, como as regras o leem: medidas da figura e o alfa em pixels dela. */
export interface SpotCharacterCutoutReadyContext {
  ok: true;
  width: number;
  height: number;
  neckRatio: number;
  face: SpotComposeRect;
  bands: FigureBand[];
  /** Alfa (0 a 255) do pixel `(x, y)` da figura inteira; 0 fora dela. */
  alpha: (x: number, y: number) => number;
}

/** O recorte do personagem foi recusado (`reason` é o motivo de `details` do 422 `SPOT_CHARACTER_CUTOUT_FAILED`). */
export interface SpotCharacterCutoutFailedContext {
  ok: false;
  reason: string;
}

/**
 * O personagem do descritor como as regras o leem (D-31 da 56): o kit, a versão da ficha fixada e o recorte, que as
 * regras 422 e as pendências da parte 5 consultam sem refazer. `null` no contexto vale como "sem personagem".
 */
export interface SpotCharacterRuleContext {
  kitId: string;
  bibleVersion: number;
  cutout: SpotCharacterCutoutReadyContext | SpotCharacterCutoutFailedContext;
}

/** Estreita o recorte: o projeto compila sem `strictNullChecks`, e sem ele o `ok` não discrimina a união. */
export function isCutoutContextReady(
  cutout: SpotCharacterRuleContext['cutout'],
): cutout is SpotCharacterCutoutReadyContext {
  return cutout.ok;
}
