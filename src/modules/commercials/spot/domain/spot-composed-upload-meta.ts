import type { SpotComposeDescriptor } from './spot-compose-descriptor';

/** A chave de `animation_assets.metadata` (na linha do plano de trás) onde a recaptura do preço guarda o que a 1.12 lê. */
export const SPOT_COMPOSED_UPLOAD_META_KEY = 'composedUpload';

/**
 * O que a rota da arte recapturada guarda para o `update_offer` (D-19). O `uploadId` da resposta é o id da linha do plano
 * de trás; o uso único é o `usedAt`: `null` até a confirmação que usa a arte gravar a hora.
 */
export interface SpotComposedUploadMeta {
  spotId: string;
  cardId: string;
  spoken: boolean;
  /** O descritor novo, normalizado, já conferido contra o atual. */
  descriptor: SpotComposeDescriptor;
  descriptorHash: string;
  /** Os planos da arte recapturada (o `uploadId` é o `backAssetId`). */
  backAssetId: string;
  foregroundAssetId: string | null;
  flatAssetId: string;
  /** sha-256 da arte achatada (`art.hash` do documento da versão nova). */
  flatHash: string;
  usedAt: string | null;
}
