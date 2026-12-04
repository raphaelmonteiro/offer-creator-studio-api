import { DataSource, EntityManager } from 'typeorm';
import { AnimationAsset } from '../../../../shared/media-assets/animation-asset.entity';
import { composedArtNotFound, composedArtUsed } from '../domain/spot-composed-upload-errors';
import {
  SPOT_COMPOSED_UPLOAD_META_KEY,
  SpotComposedUploadMeta,
} from '../domain/spot-composed-upload-meta';

/**
 * O que a rota da arte recapturada guardou para o `uploadId` (a linha `video_art` do plano de trás, D-19). Upload que não
 * existe, de outro usuário ou de outro spot responde igual (404 `SPOT_COMPOSED_ART_NOT_FOUND`); upload já usado é 422
 * `SPOT_COMPOSED_ART_USED`. Só lê: o uso único é gravado por `claimComposedUpload`.
 */
export async function findComposedUpload(
  dataSource: DataSource,
  userId: string,
  spotId: string,
  uploadId: string,
): Promise<SpotComposedUploadMeta> {
  const row = await dataSource
    .getRepository(AnimationAsset)
    .findOneBy({ id: uploadId, userId, kind: 'video_art' });
  const meta = row?.metadata?.[SPOT_COMPOSED_UPLOAD_META_KEY] as SpotComposedUploadMeta | undefined;
  if (!meta || meta.spotId !== spotId) throw composedArtNotFound();
  if (meta.usedAt) throw composedArtUsed();
  return meta;
}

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
