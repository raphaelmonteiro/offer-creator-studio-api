import type { SpotComposeDescriptor } from './spot-compose-descriptor';

/**
 * O que `art.composed` guarda no documento do spot (v3) quando `art.kind === 'composed'` (D-34): o descritor congelado
 * e o que a criação do vídeo produziu a partir dele. A 56 só declara o tipo; quem preenche é a change 62.
 */
export interface SpotComposedArt {
  /** O rascunho de onde a peça saiu (`mc_spot_compose_drafts.id`). */
  draftId: string;
  descriptor: SpotComposeDescriptor;
  /** sha256 do descritor congelado. */
  descriptorHash: string;
  /** O plano da frente (o personagem recortado); `null` quando o personagem não fica atrás de nenhum bloco. */
  foregroundAssetId: string | null;
  /** A arte achatada: o plano de trás com o da frente por cima. */
  flatAssetId: string;
  /** O que o operador viu no diálogo "Criar o vídeo". */
  estimate: { usd: number; durationS: number };
}
