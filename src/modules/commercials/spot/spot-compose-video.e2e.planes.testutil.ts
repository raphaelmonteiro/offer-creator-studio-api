import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { AnimationAsset } from '../../../shared/media-assets/animation-asset.entity';

/**
 * Dá à versão 1 de um spot composto, criado só com o plano de trás (e o achatado igual a ele), um plano da frente e uma
 * arte achatada próprios: duas linhas `video_art` novas, copiadas da de trás, que o documento passa a apontar. É o que a
 * criação grava com o personagem atrás dos cards, sem montar a captura inteira no e2e. Devolve os três ids.
 */
export async function splitComposedPlanes(
  dataSource: DataSource,
  spotId: string,
  backId: string,
): Promise<{ backId: string; frontId: string; flatId: string }> {
  const assets = dataSource.getRepository(AnimationAsset);
  const back = await assets.findOneByOrFail({ id: backId });
  const copy = async () => {
    const { id: _id, createdAt: _created, updatedAt: _updated, ...rest } = back;
    const id = randomUUID();
    await assets.insert({ ...rest, id });
    return id;
  };
  const frontId = await copy();
  const flatId = await copy();
  await dataSource.query(
    `UPDATE mc_spot_versions
        SET document = jsonb_set(
              jsonb_set(document, '{art,composed,foregroundAssetId}', to_jsonb($2::text)),
              '{art,composed,flatAssetId}', to_jsonb($3::text))
      WHERE "spotId" = $1 AND version = 1`,
    [spotId, frontId, flatId],
  );
  return { backId, frontId, flatId };
}
