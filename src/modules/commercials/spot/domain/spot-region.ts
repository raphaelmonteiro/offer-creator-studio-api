import { SpotBox, SpotCoverageRegion } from './spot-document';

/** Limites do lado da região do personagem, fração da arte (design 7.1). */
export const SPOT_REGION_LIMITS = { minSide: 0.18, maxSide: 0.65 } as const;
/** Folga de 4 px em volta de cada bloco coberto (design 10.6), em pixels da arte. */
export const SPOT_REGION_GAP_PX = 4;
/** Tamanho do canto sugerido (design 7.6). */
export const SPOT_REGION_DEFAULT_SIZE = { w: 0.45, h: 0.34 } as const;

export type SpotRegionIssueCode =
  | 'REGION_OVERLAPS_COVERED'
  | 'REGION_OUT_OF_BOUNDS'
  | 'REGION_TOO_SMALL'
  | 'REGION_TOO_LARGE';

export interface SpotRegionIssue {
  code: SpotRegionIssueCode;
  message: string;
  coveredId?: string;
}

/** `issue` de `region/validate` quando a janela não cobre o personagem (D52/D53). */
export interface SpotCharacterIssue {
  code: 'CHARACTER_UNCOVERED';
  reason: 'CHARACTER_UNCOVERED';
  message: string;
  /** Caixa detectada (D53) ou região inicial (D52). */
  characterBox?: SpotBox;
  initial?: SpotBox;
  /** Folga mínima por lado aplicada à caixa (D54). */
  margin?: number;
  requested: SpotBox;
  suggested?: SpotBox | null;
}

const EPS = 1e-9;

function overlaps(a: SpotBox, b: SpotBox): boolean {
  return (
    a.x < b.x + b.w - EPS && b.x < a.x + a.w - EPS && a.y < b.y + b.h - EPS && b.y < a.y + a.h - EPS
  );
}

/** Bloco coberto crescido pela folga (em fração, por eixo, conforme o tamanho em pixels da arte). */
function grown(box: SpotBox, art: { widthPx: number; heightPx: number }): SpotBox {
  const gx = SPOT_REGION_GAP_PX / art.widthPx;
  const gy = SPOT_REGION_GAP_PX / art.heightPx;
  return { x: box.x - gx, y: box.y - gy, w: box.w + 2 * gx, h: box.h + 2 * gy };
}

/**
 * Valida a região do personagem: dentro da arte, lados entre os limites e SEM tocar nenhum bloco
 * coberto (com folga de 4 px). Pura, sem custo; é o que o arraste do frontend chama a cada solta.
 */
export function validateRegion(
  region: SpotBox,
  regions: SpotCoverageRegion[],
  art: { widthPx: number; heightPx: number },
): SpotRegionIssue[] {
  const issues: SpotRegionIssue[] = [];
  const finite = [region.x, region.y, region.w, region.h].every(Number.isFinite);
  if (
    !finite ||
    region.x < -EPS ||
    region.y < -EPS ||
    region.x + region.w > 1 + EPS ||
    region.y + region.h > 1 + EPS
  ) {
    issues.push({
      code: 'REGION_OUT_OF_BOUNDS',
      message: 'O personagem precisa ficar dentro da arte.',
    });
    return issues;
  }
  const { minSide, maxSide } = SPOT_REGION_LIMITS;
  if (Math.min(region.w, region.h) < minSide - EPS) {
    issues.push({
      code: 'REGION_TOO_SMALL',
      message: 'A janela do personagem ficou pequena demais.',
    });
  }
  if (Math.max(region.w, region.h) > maxSide + EPS) {
    issues.push({
      code: 'REGION_TOO_LARGE',
      message: 'A janela do personagem ficou grande demais.',
    });
  }
  for (const covered of regions) {
    if (overlaps(region, grown(covered.box, art))) {
      issues.push({
        code: 'REGION_OVERLAPS_COVERED',
        message: 'O personagem não pode ficar sobre preço, nome, foto, logo ou texto da arte.',
        coveredId: covered.id,
      });
    }
  }
  return issues;
}

/**
 * Canto sugerido (design 7.6): varre os quatro cantos na ordem inferior-direito,
 * inferior-esquerdo, superior-direito, superior-esquerdo e devolve o primeiro que não toca nenhum
 * bloco coberto. Sem canto livre: null (a criação responde 422 `NO_FREE_AREA`).
 */
export function suggestRegion(
  regions: SpotCoverageRegion[],
  art: { widthPx: number; heightPx: number },
): SpotBox | null {
  const { w, h } = SPOT_REGION_DEFAULT_SIZE;
  const round = (v: number) => Math.round(v * 1e6) / 1e6;
  const corners: SpotBox[] = [
    { x: round(1 - w), y: round(1 - h), w, h },
    { x: 0, y: round(1 - h), w, h },
    { x: round(1 - w), y: 0, w, h },
    { x: 0, y: 0, w, h },
  ];
  return corners.find((corner) => validateRegion(corner, regions, art).length === 0) ?? null;
}

/** Tolerância da proporção e faixa de escala do `set_region` (design 11.3, D10). */
export const SPOT_REGION_ASPECT_TOLERANCE = 0.08;
export const SPOT_REGION_SCALE_RANGE = { min: 0.6, max: 1.6 } as const;

/**
 * A tomada escolhida só serve à região nova se a proporção fica (±8 %) e a escala fica entre
 * 0,6× e 1,6×; senão é preciso gerar de novo. Pura; razões em pixels da arte.
 */
export function isRegionScaleCompatible(
  original: SpotBox,
  next: SpotBox,
  art: { widthPx: number; heightPx: number },
): boolean {
  const ratio = (r: SpotBox) => (r.w * art.widthPx) / (r.h * art.heightPx);
  const aspectDelta = Math.abs(ratio(next) / ratio(original) - 1);
  const scale = next.w / original.w;
  return (
    aspectDelta <= SPOT_REGION_ASPECT_TOLERANCE &&
    scale >= SPOT_REGION_SCALE_RANGE.min - EPS &&
    scale <= SPOT_REGION_SCALE_RANGE.max + EPS
  );
}

/** Tolerância de arredondamento (fração da arte) ao comparar regiões. */
const CONTAIN_EPS = 0.002;

/** A região `outer` contém inteira a região `inner` (frações da arte; B7 da QA-r3). */
export function regionContains(outer: SpotBox, inner: SpotBox): boolean {
  return (
    outer.x <= inner.x + CONTAIN_EPS &&
    outer.y <= inner.y + CONTAIN_EPS &&
    outer.x + outer.w >= inner.x + inner.w - CONTAIN_EPS &&
    outer.y + outer.h >= inner.y + inner.h - CONTAIN_EPS
  );
}
