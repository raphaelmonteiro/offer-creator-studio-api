import { SpotRuleError } from './spot-errors';
import { SpotBeat, SpotBox, SpotCoverageRegion, SpotDocument } from './spot-document';
import { SpotRegionIssue, validateRegion } from './spot-region';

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
