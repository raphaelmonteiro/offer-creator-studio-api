import { SpotRuleError } from './spot-errors';
import { SpotBeat, SpotBox, SpotCoverageRegion, SpotDocument } from './spot-document';
import { regionContains, SPOT_REGION_LIMITS, SpotRegionIssue, validateRegion } from './spot-region';

/** Tolerância (feather) por lado ao exigir que a janela contenha a caixa do personagem (D53). */
export const SPOT_CHARACTER_TOLERANCE = 0.005;
/** Folga por lado da janela sugerida em volta do personagem (D53). */
export const SPOT_CHARACTER_SUGGEST_MARGIN = 0.04;

const KIND_LABEL: Record<SpotCoverageRegion['kind'], string> = {
  price: 'o preço',
  name: 'o nome',
  photo: 'a foto',
  logo: 'o logo',
  text: 'o texto',
};

const REASON: Record<SpotRegionIssue['code'], string> = {
  REGION_OVERLAPS_COVERED: 'OVERLAPS_COVERED',
  REGION_OUT_OF_BOUNDS: 'OUT_OF_BOUNDS',
  REGION_TOO_SMALL: 'TOO_SMALL',
  REGION_TOO_LARGE: 'TOO_LARGE',
};

/** "O personagem está cobrindo o preço da oferta 2. Arraste-o para outro canto." */
function overlapMessage(region: SpotCoverageRegion, beats: SpotBeat[]): string {
  const offers = beats.filter((b) => b.kind === 'offer');
  const position = offers.findIndex((b) => b.id === region.offerBeatId);
  const where = position >= 0 ? ` da oferta ${position + 1}` : ' da arte';
  return `O personagem está cobrindo ${KIND_LABEL[region.kind]}${where}. Arraste-o para outro canto.`;
}

/**
 * Em `full_frame` a região é o quadro inteiro (o clipe cobre tudo e os blocos voltam por código):
 * não há "área livre" a validar (O1 da QA, D46b).
 *
 * Região do personagem ∩ regiões cobertas = ∅, antes de qualquer chamada paga (design 10.5):
 * recusa 422 `SPOT_REGION_INVALID` com `details { reason, blocks[] }`; o texto nomeia o bloco
 * atingido. Usada no `prepare`, na cotação, no `confirm` e no `PATCH draft`.
 */
export function assertRegionFree(args: {
  region: SpotBox;
  coverage: SpotCoverageRegion[];
  art: { widthPx: number; heightPx: number };
  beats: SpotBeat[];
  /** `full_frame` dispensa a validação de área livre. */
  mode?: SpotDocument['mode'];
}): void {
  if (args.mode === 'full_frame') return;
  const issues = validateRegion(args.region, args.coverage, args.art);
  if (issues.length === 0) return;
  const first = issues[0];
  const hit = args.coverage.find((c) => c.id === first.coveredId);
  const message = hit ? overlapMessage(hit, args.beats) : first.message;
  const blocks = issues
    .map((issue) => args.coverage.find((c) => c.id === issue.coveredId))
    .filter((c): c is SpotCoverageRegion => Boolean(c))
    .map((c) => ({ id: c.id, kind: c.kind, offerBeatId: c.offerBeatId }));
  throw new SpotRuleError('SPOT_REGION_INVALID', message, { reason: REASON[first.code], blocks });
}

const round6 = (v: number) => Math.round(v * 1e6) / 1e6;

/**
 * Menor janela que contém a caixa do personagem com folga de 4 % por lado (D53), dentro da arte,
 * com lados entre o mínimo e 0,65 e livre dos blocos cobertos; `null` quando não couber.
 */
export function suggestCharacterWindow(
  box: SpotBox,
  coverage: SpotCoverageRegion[],
  art: { widthPx: number; heightPx: number },
): SpotBox | null {
  const { minSide, maxSide } = SPOT_REGION_LIMITS;
  const fit = (start: number, size: number, want: number) => {
    const length = Math.min(1, Math.max(want, minSide));
    // centraliza o personagem e empurra a janela para dentro do quadro
    const centered = start + size / 2 - length / 2;
    return { start: Math.min(1 - length, Math.max(0, centered)), length };
  };
  const m = SPOT_CHARACTER_SUGGEST_MARGIN;
  const left = Math.max(0, box.x - m);
  const right = Math.min(1, box.x + box.w + m);
  const top = Math.max(0, box.y - m);
  const bottom = Math.min(1, box.y + box.h + m);
  const fx = fit(left, right - left, right - left);
  const fy = fit(top, bottom - top, bottom - top);
  if (fx.length > maxSide + 1e-9 || fy.length > maxSide + 1e-9) return null;
  const window = {
    x: round6(fx.start),
    y: round6(fy.start),
    w: round6(fx.length),
    h: round6(fy.length),
  };
  if (!regionContains(window, box)) return null;
  return validateRegion(window, coverage, art).length === 0 ? window : null;
}

/**
 * Janela contém a região exigida do personagem (D52 e D53). Serve a dois casos, com o mesmo motivo
 * (`CHARACTER_UNCOVERED`): `set_region` (exigida = região inicial, sem tolerância) e janela inicial
 * (exigida = `characterBox` detectada, tolerância de 0,5 % por lado, com `suggested`). Só vale em
 * `art_as_is`; exigida ausente (`null`/`undefined`) não bloqueia.
 */
export function assertCharacterCovered(args: {
  /** Região que a janela precisa conter; ausente = regra não se aplica. */
  required: SpotBox | null | undefined;
  next: SpotBox;
  contextSource: SpotDocument['contextSource'];
  /** Folga por lado aceita em que a janela fica aquém da região exigida. */
  tolerance?: number;
  message?: string;
  /** Presentes → a resposta traz `suggested` (D53). */
  art?: { widthPx: number; heightPx: number };
  coverage?: SpotCoverageRegion[];
}): void {
  if (args.contextSource !== 'art_as_is' || !args.required) return;
  const tol = args.tolerance ?? 0;
  const need = args.required;
  const w = args.next;
  const covered =
    tol === 0
      ? regionContains(w, need)
      : w.x <= need.x + tol &&
        w.y <= need.y + tol &&
        w.x + w.w >= need.x + need.w - tol &&
        w.y + w.h >= need.y + need.h - tol;
  if (covered) return;
  const extra = args.art
    ? {
        characterBox: need,
        requested: args.next,
        suggested: suggestCharacterWindow(need, args.coverage ?? [], args.art),
      }
    : { initial: need, requested: args.next };
  throw new SpotRuleError(
    'SPOT_REGION_INVALID',
    args.message ?? 'A janela precisa cobrir todo o personagem que já está na arte.',
    { reason: 'CHARACTER_UNCOVERED', blocks: [], ...extra },
  );
}

/** Mensagem da janela inicial (D53). */
export const CHARACTER_WINDOW_MESSAGE =
  'A janela precisa cobrir todo o personagem da arte (inclusive o que ele segura).';

/** Janela inicial (`prepare`, cotação e `region/validate`) contra a `characterBox` detectada. */
export function assertInitialWindowCoversCharacter(
  document: SpotDocument,
  region = document.region,
): void {
  if (document.mode === 'full_frame') return;
  assertCharacterCovered({
    required: document.coverage.characterBox,
    next: region,
    contextSource: document.contextSource,
    tolerance: SPOT_CHARACTER_TOLERANCE,
    message: CHARACTER_WINDOW_MESSAGE,
    art: document.art,
    coverage: document.coverage.regions,
  });
}
