import { SpotRuleError } from './spot-errors';
import { SpotBeat, SpotBox, SpotCoverageRegion, SpotDocument } from './spot-document';
import {
  isRegionScaleCompatible,
  regionContains,
  SPOT_REGION_LIMITS,
  SpotRegionIssue,
  validateRegion,
} from './spot-region';

/** Folga mínima por lado entre a janela e a caixa do personagem (D54; substitui a tolerância de 0,5 % da D53). */
export const SPOT_CHARACTER_MIN_MARGIN = 0.02;
/** Folga preferida por lado da janela sugerida em volta do personagem (D53); degrada até o mínimo (D54). */
export const SPOT_CHARACTER_SUGGEST_MARGIN = 0.04;
/** Lado em que a caixa encosta na borda da arte (≤ 1 %): a folga não é exigida ali (D54). */
const EDGE_TOUCH = 0.01;
const EPS = 1e-9;

type Sides = { l: number; t: number; r: number; b: number };

/**
 * Folga exigida por lado: 2 %, limitada à distância até a borda da arte (a janela não sai da arte);
 * 0 no lado em que a caixa encosta na borda (≤ 1 %).
 */
function requiredMargins(box: SpotBox): Sides {
  const side = (gap: number) =>
    gap <= EDGE_TOUCH ? 0 : Math.min(SPOT_CHARACTER_MIN_MARGIN, Math.max(0, gap));
  return {
    l: side(box.x),
    t: side(box.y),
    r: side(1 - (box.x + box.w)),
    b: side(1 - (box.y + box.h)),
  };
}

/** `outer` contém `inner` com a folga exigida por lado (D54). */
function containsWithMargins(outer: SpotBox, inner: SpotBox, req: Sides): boolean {
  return (
    outer.x <= inner.x - req.l + EPS &&
    outer.y <= inner.y - req.t + EPS &&
    outer.x + outer.w >= inner.x + inner.w + req.r - EPS &&
    outer.y + outer.h >= inner.y + inner.h + req.b - EPS
  );
}

/** Combinações de folga por lado (4 % → 2 %), da mais folgada para a mais justa; lado encostado fica em 0. */
function marginCombos(box: SpotBox): Sides[] {
  const req = requiredMargins(box);
  const levels = (r: number) =>
    r === 0 ? [0] : [SPOT_CHARACTER_SUGGEST_MARGIN, 0.03, SPOT_CHARACTER_MIN_MARGIN];
  // (o clamp na borda da arte já limita a folga efetiva; a conferência usa `requiredMargins`)
  const out: Sides[] = [];
  for (const l of levels(req.l))
    for (const t of levels(req.t))
      for (const r of levels(req.r)) for (const b of levels(req.b)) out.push({ l, t, r, b });
  return out.sort((a, b) => b.l + b.t + b.r + b.b - (a.l + a.t + a.r + a.b));
}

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
 * Menor janela que contém a caixa do personagem com folga de 4 % por lado, dentro da arte, com lados
 * entre o mínimo e 0,65 e livre dos blocos cobertos. Se colidir, reduz a folga (por lado) até o mínimo
 * de 2 % (D54); `null` quando nem 2 % couber.
 */
export function suggestCharacterWindow(
  box: SpotBox,
  coverage: SpotCoverageRegion[],
  art: { widthPx: number; heightPx: number },
): SpotBox | null {
  const { minSide, maxSide } = SPOT_REGION_LIMITS;
  const req = requiredMargins(box);
  const fit = (start: number, size: number, want: number) => {
    const length = Math.min(1, Math.max(want, minSide));
    // centraliza o personagem e empurra a janela para dentro do quadro
    const centered = start + size / 2 - length / 2;
    return { start: Math.min(1 - length, Math.max(0, centered)), length };
  };
  for (const m of marginCombos(box)) {
    const left = Math.max(0, box.x - m.l);
    const right = Math.min(1, box.x + box.w + m.r);
    const top = Math.max(0, box.y - m.t);
    const bottom = Math.min(1, box.y + box.h + m.b);
    const fx = fit(left, right - left, right - left);
    const fy = fit(top, bottom - top, bottom - top);
    if (fx.length > maxSide + 1e-9 || fy.length > maxSide + 1e-9) continue;
    const window = {
      x: round6(fx.start),
      y: round6(fy.start),
      w: round6(fx.length),
      h: round6(fy.length),
    };
    if (!containsWithMargins(window, box, req)) continue;
    if (validateRegion(window, coverage, art).length === 0) return window;
  }
  return null;
}

/**
 * Janela sugerida do `set_region` (D52): contém `around` com a proporção da região inicial (D10, ±8 %),
 * escala 0,6–1,6×, lados até 0,65 e livre dos blocos cobertos; `null` quando não couber. Tenta com a
 * folga de 4 % por lado e degrada até o mínimo de 2 % (D54).
 */
export function suggestSameAspectWindow(
  around: SpotBox,
  initial: SpotBox,
  coverage: SpotCoverageRegion[],
  art: { widthPx: number; heightPx: number },
): SpotBox | null {
  const k = (initial.h * art.heightPx) / (initial.w * art.widthPx); // h = k·w em pixels → frações
  const kFrac = (k * art.widthPx) / art.heightPx;
  const req = requiredMargins(around);
  const attempt = (m: Sides): SpotBox | null => {
    const left = Math.max(0, around.x - m.l);
    const right = Math.min(1, around.x + around.w + m.r);
    const top = Math.max(0, around.y - m.t);
    const bottom = Math.min(1, around.y + around.h + m.b);
    const w = Math.max(right - left, (bottom - top) / kFrac, SPOT_REGION_LIMITS.minSide);
    const h = w * kFrac;
    if (w > SPOT_REGION_LIMITS.maxSide + 1e-9 || h > SPOT_REGION_LIMITS.maxSide + 1e-9) return null;
    const x = Math.min(1 - w, Math.max(0, (left + right) / 2 - w / 2));
    const y = Math.min(1 - h, Math.max(0, (top + bottom) / 2 - h / 2));
    const window = { x: round6(x), y: round6(y), w: round6(w), h: round6(h) };
    if (!containsWithMargins(window, around, req)) return null;
    if (!isRegionScaleCompatible(initial, window, art)) return null;
    return validateRegion(window, coverage, art).length === 0 ? window : null;
  };
  for (const m of marginCombos(around)) {
    const out = attempt(m);
    if (out) return out;
  }
  return null;
}

/** Menor caixa que contém as duas (a segunda é opcional). */
export function unionBox(a: SpotBox, b?: SpotBox | null): SpotBox {
  if (!b) return a;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    w: Math.max(a.x + a.w, b.x + b.w) - x,
    h: Math.max(a.y + a.h, b.y + b.h) - y,
  };
}

interface CharacterCoveredArgs {
  /** Região que a janela precisa conter; ausente = regra não se aplica. */
  required: SpotBox | null | undefined;
  next: SpotBox;
  contextSource: SpotDocument['contextSource'];
  /** Folga mínima exigida por lado entre a janela e a região (D54); ausente = contenção exata. */
  margin?: number;
  message?: string;
  /** Presentes → a resposta traz `suggested` (D53). */
  art?: { widthPx: number; heightPx: number };
  coverage?: SpotCoverageRegion[];
  /** Nome do campo da região exigida em `details` (`initial` no `set_region`, `characterBox` na janela inicial). */
  requiredKey?: 'initial' | 'characterBox';
  /** Caixa que a janela sugerida deve conter (padrão: a região exigida). */
  suggestAround?: SpotBox;
  /** Presente → a sugestão mantém a proporção desta região (D10; `set_region`). */
  keepAspectOf?: SpotBox;
}

/** `details` do 422 `CHARACTER_UNCOVERED`: motivo, região exigida, pedida e (com a arte) a sugerida. */
function uncoveredDetails(args: CharacterCoveredArgs, need: SpotBox): Record<string, unknown> {
  const suggested = args.art
    ? {
        suggested: args.keepAspectOf
          ? suggestSameAspectWindow(
              args.suggestAround ?? need,
              args.keepAspectOf,
              args.coverage ?? [],
              args.art,
            )
          : suggestCharacterWindow(args.suggestAround ?? need, args.coverage ?? [], args.art),
      }
    : {};
  return {
    reason: 'CHARACTER_UNCOVERED',
    blocks: [],
    [args.requiredKey ?? 'initial']: need,
    ...(args.margin ? { margin: args.margin } : {}),
    requested: args.next,
    ...suggested,
  };
}

/**
 * Janela contém a região exigida do personagem (D52 e D53). Serve a dois casos, com o mesmo motivo
 * (`CHARACTER_UNCOVERED`): `set_region` (exigida = região inicial, sem tolerância) e janela inicial
 * (exigida = `characterBox` detectada, folga mínima de 2 % por lado (D54), com `suggested`). Só vale em
 * `art_as_is`; exigida ausente (`null`/`undefined`) não bloqueia.
 */
export function assertCharacterCovered(args: CharacterCoveredArgs): void {
  if (args.contextSource !== 'art_as_is' || !args.required) return;
  const covered = args.margin
    ? containsWithMargins(args.next, args.required, requiredMargins(args.required))
    : regionContains(args.next, args.required);
  if (covered) return;
  throw new SpotRuleError(
    'SPOT_REGION_INVALID',
    args.message ?? 'A janela precisa cobrir todo o personagem que já está na arte.',
    uncoveredDetails(args, args.required),
  );
}

/** Mensagem da janela inicial (D53). */
export const CHARACTER_WINDOW_MESSAGE =
  'A janela precisa cobrir todo o personagem da arte (inclusive o que ele segura).';

/** Janela inicial (`prepare`, cotação e `region/validate`) contra a `characterBox` detectada. */
export function assertInitialWindowCoversCharacter(
  document: SpotDocument,
  region = document.region,
  /** Vídeo entregue: região inicial; a sugestão mantém a proporção dela e a contém (como no `set_region`). */
  initialRegion?: SpotBox,
): void {
  if (document.mode === 'full_frame') return;
  assertCharacterCovered({
    required: document.coverage.characterBox,
    next: region,
    contextSource: document.contextSource,
    margin: SPOT_CHARACTER_MIN_MARGIN,
    message: CHARACTER_WINDOW_MESSAGE,
    requiredKey: 'characterBox',
    art: document.art,
    coverage: document.coverage.regions,
    ...(initialRegion
      ? {
          suggestAround: unionBox(initialRegion, document.coverage.characterBox),
          keepAspectOf: initialRegion,
        }
      : {}),
  });
}

/**
 * `set_region` em `art_as_is` (D52): a janela nova contém a região inicial. O 422 traz `suggested`
 * (D53), calculado contra a região inicial ∪ a caixa do personagem, quando existir.
 */
export function assertWindowCoversInitial(
  document: SpotDocument,
  next: SpotBox,
  initialRegion: SpotBox = document.region,
): void {
  assertCharacterCovered({
    required: initialRegion,
    next,
    contextSource: document.contextSource,
    art: document.art,
    coverage: document.coverage.regions,
    suggestAround: unionBox(initialRegion, document.coverage.characterBox),
    keepAspectOf: initialRegion,
  });
}
