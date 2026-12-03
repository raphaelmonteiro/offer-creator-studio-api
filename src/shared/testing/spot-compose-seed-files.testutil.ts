import * as fs from 'fs/promises';
import * as path from 'path';
import { SeedFileTarget } from './e2e-seed-scenes';

/** A pasta da semente do "Compor a peça" dentro de `UPLOAD_DEST`: os PNGs dos kits e o logo do cliente. */
export const SEED_FILES_DIR = 'spot-compose-seed';

/** Grava um PNG da semente em `<uploads>/spot-compose-seed` e devolve a URL pelo `CDN_URL` (a mesma a cada execução). */
export async function writeSeedPng(
  target: SeedFileTarget,
  filename: string,
  png: Buffer,
): Promise<string> {
  const dir = path.join(target.uploadsDir, SEED_FILES_DIR);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, filename), png);
  return `${target.cdnUrl.replace(/\/+$/, '')}/${SEED_FILES_DIR}/${filename}`;
}
