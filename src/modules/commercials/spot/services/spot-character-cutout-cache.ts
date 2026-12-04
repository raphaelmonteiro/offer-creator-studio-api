import { createHash } from 'crypto';
import * as fs from 'fs/promises';
import * as path from 'path';
import { writeFileAtomic } from '../../../../shared/fs/write-file-atomic';
import type { SpotCharacterFigure } from '../domain/spot-character-figure';
import type { McStorageService } from '../../services/mc-storage.service';

/** Sobe quando o algoritmo do recorte ou das medidas da figura muda: o cache antigo deixa de valer (D-12). */
export const SPOT_CUTOUT_ALGO_VERSION = 2;
const CACHE_REL_DIR = 'commercials/spot-cutouts';

/** O que o disco guarda por vista mestre: as medidas da figura, ou a recusa do recorte (a falha também fica em cache). */
export type SpotCutoutCacheEntry =
  | { failed: false; figure: SpotCharacterFigure }
  | { failed: true; reason: string };

/** O nome do arquivo em cache: `sha256(vista mestre + ":" + versão do algoritmo)`. */
export function cutoutCacheKey(masterViewAssetId: string): string {
  return createHash('sha256')
    .update(`${masterViewAssetId}:${SPOT_CUTOUT_ALGO_VERSION}`)
    .digest('hex');
}

/** O endereço público do PNG em cache. */
export function cutoutPngUrl(hash: string): string {
  return `/uploads/${CACHE_REL_DIR}/${hash}.png`;
}

const absolute = (storage: McStorageService, hash: string, ext: 'png' | 'json'): string =>
  path.join(storage.uploadsDir(), CACHE_REL_DIR, `${hash}.${ext}`);

/**
 * Lê o cache; `null` quando não há, ou quando as medidas estão sem o PNG (escrita pela metade em outra época). O
 * `.json` é gravado por último, então a presença dele diz que o PNG já está inteiro.
 */
export async function readCutoutCache(
  storage: McStorageService,
  hash: string,
): Promise<SpotCutoutCacheEntry | null> {
  try {
    const entry = JSON.parse(
      await fs.readFile(absolute(storage, hash, 'json'), 'utf8'),
    ) as SpotCutoutCacheEntry;
    if (!entry.failed) await fs.access(absolute(storage, hash, 'png'));
    return entry;
  } catch {
    return null;
  }
}

/** Grava o PNG e depois as medidas (ou a falha), cada um por escrita atômica: duas abas gravam o mesmo conteúdo. */
export async function writeCutoutCache(
  storage: McStorageService,
  hash: string,
  entry: SpotCutoutCacheEntry,
  png?: Buffer,
): Promise<void> {
  if (png) await writeFileAtomic(absolute(storage, hash, 'png'), (temp) => fs.writeFile(temp, png));
  await writeFileAtomic(absolute(storage, hash, 'json'), (temp) =>
    fs.writeFile(temp, JSON.stringify(entry)),
  );
}
