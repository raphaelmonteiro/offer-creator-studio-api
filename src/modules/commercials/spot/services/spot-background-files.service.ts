import { Injectable } from '@nestjs/common';
import * as fs from 'fs/promises';
import * as path from 'path';
import { McStorageService } from '../../services/mc-storage.service';

/**
 * Os arquivos dos fundos gerados em `uploads/commercials/spot-compose/<rascunho>/` (change 58, D-11): a imagem final
 * `<geração>.png` e a miniatura `<geração>-thumb.jpg`. Fora de `animation_assets` e do Template Pro: o GC de comerciais
 * seleciona por `animation_assets` e não toca nesta pasta. A escrita é a atômica do `McStorageService`.
 */
@Injectable()
export class SpotBackgroundFilesService {
  constructor(private readonly storage: McStorageService) {}

  /** A pasta do rascunho, relativa a `/uploads`. */
  relDir(draftId: string): string {
    return `commercials/spot-compose/${path.basename(draftId)}`;
  }

  /** Grava a imagem e a miniatura e devolve as URLs públicas. */
  async save(
    draftId: string,
    backgroundId: string,
    files: { image: Buffer; thumb: Buffer },
  ): Promise<{ imageUrl: string; thumbUrl: string }> {
    const dir = this.relDir(draftId);
    const imageUrl = await this.storage.saveFile(dir, `${backgroundId}.png`, files.image);
    const thumbUrl = await this.storage.saveFile(dir, `${backgroundId}-thumb.jpg`, files.thumb);
    return { imageUrl, thumbUrl };
  }

  /** Apaga arquivos pelas URLs (o que não existe não é erro). */
  async remove(urls: string[]): Promise<void> {
    await Promise.all(
      urls.map(async (url) => {
        const file = this.storage.absoluteFromUrl(url);
        if (file) await fs.rm(file, { force: true });
      }),
    );
  }

  /** Apaga a pasta do rascunho com tudo dentro; pasta ausente não é erro. */
  async removeDraftFolder(draftId: string): Promise<void> {
    await fs.rm(path.join(this.storage.uploadsDir(), this.relDir(draftId)), {
      recursive: true,
      force: true,
    });
  }

  /** O conteúdo do arquivo da URL; falha quando ele não está em `uploads`. */
  async read(url: string): Promise<Buffer> {
    const file = this.storage.absoluteFromUrl(url);
    if (!file) throw new Error('arquivo fora de uploads');
    return fs.readFile(file);
  }

  /** O arquivo da URL está em `uploads`. */
  async exists(url: string): Promise<boolean> {
    const file = this.storage.absoluteFromUrl(url);
    if (!file) return false;
    return fs.access(file).then(
      () => true,
      () => false,
    );
  }
}
