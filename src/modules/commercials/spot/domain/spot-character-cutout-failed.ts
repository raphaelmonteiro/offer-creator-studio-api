import { SpotRuleError } from './spot-errors';

/** O recorte do personagem não deu (422 `SPOT_CHARACTER_CUTOUT_FAILED`): `reason` diz por quê, e nunca se improvisa um quadrado da vista mestre. */
export function characterCutoutFailed(
  reason: string,
  extra: Record<string, unknown> = {},
): SpotRuleError {
  return new SpotRuleError(
    'SPOT_CHARACTER_CUTOUT_FAILED',
    'Não foi possível recortar o personagem para compor sobre a arte.',
    { reason, ...extra },
  );
}
