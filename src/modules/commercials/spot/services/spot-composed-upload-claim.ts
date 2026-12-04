import { EntityManager } from 'typeorm';
import { AnimationAsset } from '../../../../shared/media-assets/animation-asset.entity';
import { SPOT_COMPOSED_UPLOAD_META_KEY } from '../domain/spot-composed-upload-meta';

/**
 * Grava o uso único do upload: um `UPDATE` condicional em `composedUpload.usedAt` (nulo), que só um dos pedidos
 * simultâneos ganha. `false` = outro pedido já usou a arte (quem chama lança `SPOT_COMPOSED_ART_USED`, e a transação
 * desfaz o resto).
 */
export async function claimComposedUpload(
  manager: EntityManager,
  userId: string,
  uploadId: string,
): Promise<boolean> {
  const claimed = await manager
    .createQueryBuilder()
    .update(AnimationAsset)
    .set({
      metadata: () =>
        `jsonb_set(metadata, '{${SPOT_COMPOSED_UPLOAD_META_KEY},usedAt}', to_jsonb(CAST(:usedAt AS text)))`,
    })
    .where(
      `id = :id AND "userId" = :userId AND kind = 'video_art'
        AND jsonb_exists(metadata, :key) AND (metadata #>> :usedPath) IS NULL`,
      {
        id: uploadId,
        userId,
        key: SPOT_COMPOSED_UPLOAD_META_KEY,
        usedPath: `{${SPOT_COMPOSED_UPLOAD_META_KEY},usedAt}`,
      },
    )
    .setParameter('usedAt', new Date().toISOString())
    .execute();
  return (claimed.affected ?? 0) === 1;
}
