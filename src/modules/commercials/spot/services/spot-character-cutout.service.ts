import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import * as sharp from 'sharp';
import { DataSource } from 'typeorm';
import { AnimationAsset } from '../../../../shared/media-assets/animation-asset.entity';
import { TerminalProviderError } from '../../../../shared/providers/provider-errors';
import { assertBorder, keyBackground, RawImage, readRaw } from '../../services/mc-body-tile-image';
import { McStorageService } from '../../services/mc-storage.service';
import { SPOT_CHARACTER_OPAQUE_ALPHA } from '../domain/spot-character-figure';
import { SpotRuleError } from '../domain/spot-errors';

/** Menor retângulo que contém a figura (alfa > 16); `null` quando não sobra nada. */
export function figureBounds(raw: RawImage): sharp.Region | null {
  let minX = raw.width;
  let minY = raw.height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < raw.height; y += 1) {
    for (let x = 0; x < raw.width; x += 1) {
      if (raw.data[(y * raw.width + x) * 4 + 3] <= SPOT_CHARACTER_OPAQUE_ALPHA) continue;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
  }
  if (maxX < 0) return null;
  return { left: minX, top: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

const failed = (reason: string, extra: Record<string, unknown> = {}) =>
  new SpotRuleError(
    'SPOT_CHARACTER_CUTOUT_FAILED',
    'Não foi possível recortar o personagem para compor sobre a arte.',
    { reason, ...extra },
  );

/**
 * Corpo do personagem com alfa para o `composite` (D63): a vista mestre da Bíblia (corpo inteiro
 * sobre fundo liso, 6) tem o fundo chaveado pelos utilitários do tile de corpo (`assertBorder` +
 * `keyBackground`, sharp, custo zero) e é cortada rente à figura. Fundo que não é liso →
 * `SPOT_CHARACTER_CUTOUT_FAILED` (era `BODY_TILE_BORDER_NOT_UNIFORM`); nunca improvisa.
 */
@Injectable()
export class SpotCharacterCutoutService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly storage: McStorageService,
  ) {}

  async build(masterViewAssetId: string): Promise<Buffer> {
    const asset = await this.dataSource
      .getRepository(AnimationAsset)
      .findOneBy({ id: masterViewAssetId });
    const source = asset?.fileUrl ? await this.storage.readUploadsFile(asset.fileUrl) : null;
    if (!source) {
      throw new TerminalProviderError(
        'Arquivo da vista mestre do spot não encontrado',
        'missing_input_asset',
      );
    }
    const raw = await readRaw(source);
    const uniformity = await assertBorder(raw).catch((err: { response?: { code?: string } }) => {
      throw failed(err.response?.code ?? 'BORDER_CHECK_FAILED');
    });
    keyBackground(raw, uniformity);
    const bounds = figureBounds(raw);
    if (!bounds) throw failed('NO_FIGURE');
    return sharp(raw.data, { raw: { width: raw.width, height: raw.height, channels: 4 } })
      .extract(bounds)
      .png()
      .toBuffer();
  }
}
