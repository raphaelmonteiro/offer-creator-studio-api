import type { SpotDocument } from './spot-document';

/** O código do teto da qualidade, o mesmo de `checkTierCeiling`. */
const CEILING_CODE = 'SPOT_TIER_CEILING_EXCEEDED';

/** No spot composto as ofertas não mudam no vídeo: só o texto da abertura ou do fechamento encurta a produção (D-17). */
export const SPOT_COMPOSED_CEILING_MESSAGE =
  'Esta produção passa do limite do nível escolhido: encurte o texto da abertura ou do fechamento.';

/**
 * O `blocked` da cotação com a mensagem do modo novo quando é o teto da qualidade e o spot é composto (change 62, task
 * 1.10); qualquer outro caso fica como veio (a mensagem de hoje nos outros modos, `null` sem bloqueio).
 */
export function composedCeilingBlock(
  document: SpotDocument,
  blocked: { code: string; message: string } | null,
): { code: string; message: string } | null {
  if (document.art.kind !== 'composed' || blocked?.code !== CEILING_CODE) return blocked;
  return { code: blocked.code, message: SPOT_COMPOSED_CEILING_MESSAGE };
}
