import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { McSpot } from './entities/mc-spot.entity';
import { McSpotCandidate } from './entities/mc-spot-candidate.entity';
import { McSpotVersion } from './entities/mc-spot-version.entity';
import { compiledFixture } from './services/spot-ops.fixture';

/**
 * Leva a versão 1 de um spot recém-criado ao estado em que as operações valem (`finalized`, roteiro medido e uma tomada
 * escolhida), direto no banco: o caminho até lá (prepare, motor, revisão) é de outras changes e chamaria fornecedor.
 */
export async function finalizeVersionOne(dataSource: DataSource, spotId: string): Promise<void> {
  const versions = dataSource.getRepository(McSpotVersion);
  const version = await versions.findOneByOrFail({ spotId, version: 1 });
  const candidates = dataSource.getRepository(McSpotCandidate);
  const clip = await candidates.save(
    candidates.create({
      spotId,
      versionId: version.id,
      round: 0,
      idx: 0,
      engineKey: 'hedra_c3',
      engineModel: 'hedra-character-3',
      variant: 'apresenta/v0',
      status: 'ready',
      assetId: randomUUID(),
      measured: { durationMs: 24_000 },
      framing: { ok: true, bbox: { x: 0.2, y: 0.2, w: 0.5, h: 0.7 }, score: 0.9 },
      inspection: { status: 'ok', notes: [] },
      vetoes: [],
      chosen: true,
    }),
  );
  await versions.update(
    { id: version.id },
    {
      status: 'finalized',
      rounds: 1,
      compiled: compiledFixture(24_000, { audioAssetId: randomUUID(), beats: [] }) as never,
      chosenCandidateId: clip.id,
    },
  );
  await dataSource.getRepository(McSpot).update({ id: spotId }, { status: 'finalized' });
}

/**
 * Apaga o que o spec criou, só pelos ids que ele anotou (L-33): os arquivos da arte (as linhas de `animation_assets` que as
 * versões apontam, mais os uploads anotados), eventos, cotações, tomadas, versões, spots e rascunhos.
 */
export async function removeSpotRows(
  dataSource: DataSource,
  ids: { spots: string[]; uploads: string[]; drafts: string[] },
): Promise<void> {
  const assets = await dataSource.query(
    `SELECT DISTINCT unnest(ARRAY[document->'art'->>'assetId', document->'art'->'composed'->>'flatAssetId',
        document->'art'->'composed'->>'foregroundAssetId']) AS id
       FROM mc_spot_versions WHERE "spotId" = ANY($1::uuid[])`,
    [ids.spots],
  );
  const assetIds = [...assets.map((row: { id: string | null }) => row.id), ...ids.uploads].filter(
    (id): id is string => Boolean(id),
  );
  const remove = (sql: string, list: string[]) => dataSource.query(sql, [list]);
  await remove(`DELETE FROM mc_events WHERE "refId" = ANY($1::uuid[])`, ids.spots);
  await remove(`DELETE FROM mc_spot_quotes WHERE "spotId" = ANY($1::uuid[])`, ids.spots);
  await remove(`DELETE FROM mc_spot_candidates WHERE "spotId" = ANY($1::uuid[])`, ids.spots);
  await remove(
    `UPDATE mc_spots SET "currentVersionId" = NULL WHERE id = ANY($1::uuid[])`,
    ids.spots,
  );
  await remove(`DELETE FROM mc_spot_versions WHERE "spotId" = ANY($1::uuid[])`, ids.spots);
  await remove(`DELETE FROM mc_spots WHERE id = ANY($1::uuid[])`, ids.spots);
  await remove(`DELETE FROM mc_spot_compose_drafts WHERE id = ANY($1::uuid[])`, ids.drafts);
  await remove(`DELETE FROM animation_assets WHERE id = ANY($1::uuid[])`, assetIds);
}
