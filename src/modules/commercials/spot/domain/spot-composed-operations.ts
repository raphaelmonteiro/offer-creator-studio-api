import { SpotRuleError } from './spot-errors';
import type { SpotDocument } from './spot-document';
import type { SpotOperationParams } from './spot-operation-params';

export const SPOT_COMPOSED_OPERATION_UNAVAILABLE = 'SPOT_COMPOSED_OPERATION_UNAVAILABLE';
export const SPOT_COMPOSED_ART_REQUIRED = 'SPOT_COMPOSED_ART_REQUIRED';

/** 422 de `set_region`: a janela do personagem é a que a peça definiu, e só a peça a muda. */
const CHARACTER_STAYS =
  'Na peça composta, o personagem fica onde você o pôs na peça e não muda aqui.';
/** 422 de `coverage/detect` e `region/validate`: a cobertura e a região vêm do descritor. */
const REGIONS_FROM_PIECE = 'Na peça composta, as regiões vêm da peça e não mudam aqui.';

const unavailable = (message: string): SpotRuleError =>
  new SpotRuleError(SPOT_COMPOSED_OPERATION_UNAVAILABLE, message);

/**
 * `coverage/detect` e `region/validate` não valem no spot composto (D-18, 422 `SPOT_COMPOSED_OPERATION_UNAVAILABLE`):
 * a cobertura sai do descritor e a região é o personagem da peça. Os outros modos seguem como hoje.
 */
export function assertComposedRegionsFixed(document: SpotDocument): void {
  if (document.art.kind === 'composed') throw unavailable(REGIONS_FROM_PIECE);
}

/**
 * Operações da cotação no spot composto (D-18): `set_region` é 422 `SPOT_COMPOSED_OPERATION_UNAVAILABLE` e `update_offer`
 * sem `composedArtUploadId` (ausente ou `null`) é 422 `SPOT_COMPOSED_ART_REQUIRED`, porque o preço de um card muda
 * pelo "O preço mudou", que refaz a arte. `edit_script`, `set_preset`, `generate_another` e `produce` seguem como hoje.
 */
export function assertComposedOperationAllowed(
  document: SpotDocument,
  params: SpotOperationParams,
): void {
  if (document.art.kind !== 'composed') return;
  if (params.operation === 'set_region') throw unavailable(CHARACTER_STAYS);
  if (params.operation === 'update_offer' && !params.composedArtUploadId) {
    throw new SpotRuleError(
      SPOT_COMPOSED_ART_REQUIRED,
      'Na peça composta, o preço muda pelo "O preço mudou" desta tela, que refaz a arte.',
    );
  }
}
