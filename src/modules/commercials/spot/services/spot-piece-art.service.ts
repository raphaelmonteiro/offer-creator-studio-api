import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { createHash } from 'crypto';
import { DataSource } from 'typeorm';
import { AnimationAsset } from '../../../../shared/media-assets/animation-asset.entity';
import { assertSpotFormatEnabled } from '../../domain/mc-pipeline.config';
import { McStorageService } from '../../services/mc-storage.service';
import { GeneratedSpotArtDto } from '../dto/generated-art.dto';
import { SpotRuleError, spotErrorToHttp } from '../domain/spot-errors';
import { layoutOfDescriptor, pieceCoverageBoxes } from '../domain/spot-piece-coverage';
import {
  descriptorHash,
  normalizeColor,
  SPOT_PIECE_RENDERER_VERSION,
  SpotPieceDescriptor,
  SpotPieceItem,
} from '../domain/spot-piece-descriptor';
import { SPOT_PIECE_LAYOUT_VERSION } from '../domain/spot-piece-layout';
import { parseSpotConfig } from '../domain/spot-engine-config';
import type { SpotBox } from '../domain/spot-document';
import { SpotGalleryItemsService } from './spot-gallery-items.service';
import { resolveSpotPieceClient } from './spot-piece-client';
import { SpotPieceRenderer } from './spot-piece-renderer';

export interface SpotGeneratedArtView {
  assetId: string;
  url: string;
  widthPx: number;
  heightPx: number;
  aspectRatio: '4:5' | '9:16';
  reused: boolean;
  piece: SpotPieceDescriptor;
  coverage: {
    status: 'confirmed';
    source: 'layout';
    regions: Array<{ kind: string; box: SpotBox; offerIndex: number | null }>;
  };
  window: SpotBox;
}

const notFound = () =>
  new NotFoundException({
    code: 'SPOT_GENERATED_ART_NOT_FOUND',
    message: 'A peça montada não foi encontrada.',
  });

/**
 * Montagem da peça (design 3 e 5.3): valida, desenha por código e grava o PNG como asset
 * `video_art` do usuário (o mesmo asset é a prévia e a arte do spot, D56). Idempotente por
 * `descriptorHash`; o arquivo é gravado antes do insert (nunca asset sem arquivo).
 */
@Injectable()
export class SpotPieceArtService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly storage: McStorageService,
    private readonly gallery: SpotGalleryItemsService,
    private readonly renderer: SpotPieceRenderer,
  ) {}

  async assemble(userId: string, dto: GeneratedSpotArtDto): Promise<SpotGeneratedArtView> {
    try {
      assertSpotFormatEnabled();
      const items = await this.gallery.resolve(dto.items, parseSpotConfig().offersMax);
      const client = await resolveSpotPieceClient(this.dataSource, dto.clientId);
      const descriptor: SpotPieceDescriptor = {
        layoutVersion: SPOT_PIECE_LAYOUT_VERSION,
        background: { type: 'solid', color: normalizeColor(dto.background.color) },
        format: dto.format,
        client,
        items,
      };
      return await this.ensure(userId, descriptor);
    } catch (err) {
      throw spotErrorToHttp(err);
    }
  }

  /** Asset da peça para o descritor: reaproveita o do mesmo hash ou desenha e grava um novo. */
  async ensure(userId: string, descriptor: SpotPieceDescriptor): Promise<SpotGeneratedArtView> {
    const { asset, reused } = await this.ensureAsset(userId, descriptor);
    return this.view(asset, descriptor, reused);
  }

  /**
   * Regera a arte da peça (`update_offer`, design 7): mesmo layout, dados novos. Devolve o asset e
   * o hash do PNG para a versão N+1; repetição do mesmo descritor reaproveita o asset.
   */
  async regenerate(
    userId: string,
    descriptor: SpotPieceDescriptor,
  ): Promise<{ assetId: string; contentHash: string }> {
    const { asset } = await this.ensureAsset(userId, descriptor);
    return { assetId: asset.id, contentHash: asset.contentHash as string };
  }

  private async ensureAsset(
    userId: string,
    descriptor: SpotPieceDescriptor,
  ): Promise<{ asset: AnimationAsset; reused: boolean }> {
    const hash = descriptorHash(descriptor);
    const existing = await this.dataSource
      .getRepository(AnimationAsset)
      .createQueryBuilder('asset')
      .where('asset.userId = :userId', { userId })
      .andWhere("asset.kind = 'video_art' AND asset.status = 'ready'")
      .andWhere("asset.metadata ->> 'descriptorHash' = :hash", { hash })
      .orderBy('asset.createdAt', 'ASC')
      .getOne();
    if (existing) return { asset: existing, reused: true };
    if (!(await this.renderer.isAvailable())) {
      throw new SpotRuleError(
        'RENDER_UNAVAILABLE',
        'Este ambiente não consegue desenhar a peça (fonte de texto ausente).',
        { missing: ['fonts'] },
      );
    }
    const png = await this.draw(descriptor);
    const contentHash = createHash('sha256').update(png).digest('hex');
    const name = `piece-${hash.slice(0, 16)}.png`;
    const fileUrl = await this.storage.saveFile(`commercials/art/${userId}`, name, png);
    const layout = layoutOfDescriptor(descriptor);
    const asset = await this.dataSource.getRepository(AnimationAsset).save({
      userId,
      kind: 'video_art' as const,
      status: 'ready' as const,
      name: name.slice(0, 200),
      origin: 'code_generated' as const,
      fileUrl,
      mimeType: 'image/png',
      width: layout.widthPx,
      height: layout.heightPx,
      fileSize: String(png.length),
      hasAlpha: false,
      contentHash,
      metadata: {
        aspectRatio: descriptor.format,
        descriptorHash: hash,
        piece: descriptor,
        rendererVersion: SPOT_PIECE_RENDERER_VERSION,
      },
    });
    return { asset: asset as AnimationAsset, reused: false };
  }

  /** `GET generated-art/:assetId`: 404 para inexistente, de outro usuário ou que não é peça montada. */
  async get(userId: string, assetId: string): Promise<SpotGeneratedArtView> {
    const asset = await this.dataSource
      .getRepository(AnimationAsset)
      .findOneBy({ id: assetId, userId, kind: 'video_art' });
    const piece = asset?.metadata?.piece as SpotPieceDescriptor | undefined;
    if (!asset || !piece) throw notFound();
    return this.view(asset, piece, true);
  }

  private async draw(descriptor: SpotPieceDescriptor): Promise<Buffer> {
    const items = await Promise.all(
      descriptor.items.map(async (item, itemIndex) => ({
        name: item.name,
        price: item.price,
        unit: item.unit,
        photo: await this.readPhoto(item, itemIndex),
      })),
    );
    return this.renderer.render({
      layout: layoutOfDescriptor(descriptor),
      color: descriptor.background.color,
      items,
      logo: descriptor.client ? await this.readLogo(descriptor.client.logoUrl) : null,
    });
  }

  private async readLogo(logoUrl: string): Promise<Buffer> {
    const bytes = await this.storage.readUploadsFile(logoUrl);
    if (!bytes) {
      throw new SpotRuleError(
        'SPOT_GENERATED_ART_IMAGE_UNREADABLE',
        'O logo do cliente não está mais disponível. Troque o logo do cliente.',
        { target: 'logo' },
      );
    }
    return bytes;
  }

  private async readPhoto(item: SpotPieceItem, itemIndex: number): Promise<Buffer> {
    const bytes = await this.storage.readUploadsFile(item.imageUrl);
    if (!bytes) {
      throw new SpotRuleError(
        'SPOT_GENERATED_ART_IMAGE_UNREADABLE',
        `A foto do item ${itemIndex + 1} não está mais disponível. Escolha outra foto da galeria.`,
        { itemIndex, target: 'item' },
      );
    }
    return bytes;
  }

  private view(
    asset: AnimationAsset,
    descriptor: SpotPieceDescriptor,
    reused: boolean,
  ): SpotGeneratedArtView {
    const layout = layoutOfDescriptor(descriptor);
    return {
      assetId: asset.id,
      url: asset.fileUrl ?? '',
      widthPx: layout.widthPx,
      heightPx: layout.heightPx,
      aspectRatio: descriptor.format,
      reused,
      piece: descriptor,
      coverage: { status: 'confirmed', source: 'layout', regions: pieceCoverageBoxes(layout) },
      window: layout.window,
    };
  }
}
