import type { SpotComposeDescriptor } from './spot-compose-descriptor';
import { composeDescriptorHash } from './spot-compose-descriptor-hash';
import type { SpotComposedUploadMeta } from './spot-composed-upload-meta';

export const UPLOADED_BACK_ASSET = '00000000-0000-4000-8000-0000000000b1';
export const UPLOADED_FLAT_HASH = 'e'.repeat(64);

/** O que a rota da arte recapturada guardaria para o `descriptor` novo (sem plano da frente, a arte achatada é a de trás). */
export function composedUploadMeta(
  descriptor: SpotComposeDescriptor,
  over: Partial<SpotComposedUploadMeta> = {},
): SpotComposedUploadMeta {
  return {
    spotId: '00000000-0000-4000-8000-0000000000e1',
    cardId: '',
    spoken: true,
    descriptor,
    descriptorHash: composeDescriptorHash(descriptor),
    backAssetId: UPLOADED_BACK_ASSET,
    foregroundAssetId: null,
    flatAssetId: UPLOADED_BACK_ASSET,
    flatHash: UPLOADED_FLAT_HASH,
    usedAt: null,
    ...over,
  };
}
