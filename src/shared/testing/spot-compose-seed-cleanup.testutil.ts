import * as fs from 'fs/promises';
import * as path from 'path';
import { DataSource } from 'typeorm';
import { SeedFileTarget } from './e2e-seed-scenes';
import { SEED_FILES_DIR } from './spot-compose-seed-files.testutil';
import type { SpotComposeSeedIds } from './spot-compose-seed.testutil';

/**
 * Apaga só pelos ids que a semente devolveu (L-33), na ordem das FKs: versões da ficha, kits, linhas de
 * `animation_assets`, mascotes, fotos, lojas, clientes e, se a semente criou o próprio usuário, o usuário. Depois os arquivos.
 */
export async function cleanupSpotComposeSeed(
  dataSource: DataSource,
  target: SeedFileTarget,
  ids: SpotComposeSeedIds,
): Promise<void> {
  const remove = (table: string, list: string[]) =>
    dataSource.query(`DELETE FROM "${table}" WHERE id = ANY($1::uuid[])`, [list]);
  await remove('mc_character_bible_versions', ids.bibleVersionIds);
  await remove('mc_character_kits', ids.kitIds);
  await remove('animation_assets', ids.assetIds);
  await remove('mascots', ids.mascotIds);
  await remove('gallery_images', ids.photoIds);
  await remove('client_stores', ids.storeIds);
  await remove('clients', ids.clientIds);
  if (ids.ownUserId) await remove('users', [ids.ownUserId]);
  await Promise.all(
    ids.filenames.map((file) => fs.rm(path.join(target.uploadsDir, file), { force: true })),
  );
  await fs.rm(path.join(target.uploadsDir, SEED_FILES_DIR), { recursive: true, force: true });
}
