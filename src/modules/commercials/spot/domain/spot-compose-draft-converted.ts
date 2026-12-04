import { SpotRuleError } from './spot-errors';

/** 422 `SPOT_COMPOSE_DRAFT_CONVERTED`: o rascunho já virou vídeo e não muda mais (nem o descritor, nem os fundos). */
export const draftConvertedError = (spotId: string): SpotRuleError =>
  new SpotRuleError(
    'SPOT_COMPOSE_DRAFT_CONVERTED',
    'Este rascunho já virou vídeo e não muda mais.',
    { spotId },
  );
