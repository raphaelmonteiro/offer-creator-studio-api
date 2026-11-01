import { Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';
import { ProductsService } from '../../../products/products.service';
import { McArtService } from '../../services/mc-art.service';
import { McFromArtService } from '../../services/mc-from-art.service';
import { BuildSpotDocumentInput, buildOfferBeats } from '../domain/spot-document.builder';
import { buildTypedOfferBeat, SpotBox, SpotOfferBeat } from '../domain/spot-document';
import { SpotRuleError } from '../domain/spot-errors';
import { layoutOfDescriptor, pieceCoverageBoxes } from '../domain/spot-piece-coverage';
import type { SpotPieceDescriptor } from '../domain/spot-piece-descriptor';
import { CreateSpotDto, SpotOfferDto } from '../dto/create-spot.dto';
import { SpotGalleryItemsService } from './spot-gallery-items.service';

/** O que a criação lê da origem de arte e das ofertas (arte enviada/Chroma ou peça montada). */
export interface ResolvedSpotSource {
  art: BuildSpotDocumentInput['art'];
  products: BuildSpotDocumentInput['products'];
  offerBeats?: SpotOfferBeat[];
  coverage?: BuildSpotDocumentInput['coverage'];
  region?: SpotBox;
  contextSource: 'art_as_is' | 'composite';
  mode: 'over_art' | 'full_frame';
}

const artNotFound = () =>
  new SpotRuleError('SPOT_ART_NOT_FOUND', 'A arte escolhida não foi encontrada.');

/** Resolve a origem de arte exclusiva do `POST spots` (design 4): arte rasterizada ou peça montada. */
@Injectable()
export class SpotCreateSourceService {
  constructor(
    private readonly art: McArtService,
    private readonly fromArt: McFromArtService,
    private readonly products: ProductsService,
    private readonly gallery: SpotGalleryItemsService,
  ) {}

  resolve(userId: string, dto: CreateSpotDto): Promise<ResolvedSpotSource> {
    return dto.generatedArt ? this.fromPiece(userId, dto) : this.fromUpload(userId, dto);
  }

  /** Peça montada: ofertas, cobertura e janela vêm do asset e do layout puro, nunca do corpo (D57). */
  private async fromPiece(userId: string, dto: CreateSpotDto): Promise<ResolvedSpotSource> {
    if (dto.mode === 'full_frame') {
      throw new SpotRuleError(
        'SPOT_GENERATED_ART_MODE_UNSUPPORTED',
        'A peça montada só aceita o personagem sobre a arte.',
        { mode: dto.mode },
      );
    }
    if (dto.contextSource === 'art_as_is') {
      throw new SpotRuleError(
        'SPOT_GENERATED_ART_CONTEXT_INVALID',
        'A peça montada usa sempre o contexto composto.',
        { contextSource: dto.contextSource },
      );
    }
    const asset = await this.art.findOwned(userId, dto.generatedArt.assetId).catch(() => null);
    const piece = asset?.metadata?.piece as SpotPieceDescriptor | undefined;
    if (!asset || !piece) {
      throw new NotFoundException({
        code: 'SPOT_GENERATED_ART_NOT_FOUND',
        message: 'A peça montada não foi encontrada.',
      });
    }
    const layout = layoutOfDescriptor(piece);
    const { items, ...pieceRef } = piece;
    return {
      art: {
        assetId: asset.id,
        widthPx: layout.widthPx,
        heightPx: layout.heightPx,
        aspectRatio: piece.format,
        hash: asset.contentHash as string,
        source: null,
        piece: pieceRef,
      },
      products: [],
      offerBeats: items.map((item) => buildTypedOfferBeat(randomUUID(), item)),
      coverage: pieceCoverageBoxes(layout),
      region: dto.region ?? layout.window,
      contextSource: 'composite',
      mode: 'over_art',
    };
  }

  private async fromUpload(userId: string, dto: CreateSpotDto): Promise<ResolvedSpotSource> {
    const offers = dto.offers ?? [];
    if (dto.sourceArt) assertCatalogOnly(offers);
    const art = await this.resolveArt(userId, dto);
    const beats = await this.offerBeats(offers);
    return {
      art,
      products: beats.catalog,
      offerBeats: beats.all,
      coverage: dto.coverage?.regions,
      region: dto.region,
      contextSource: dto.contextSource ?? 'art_as_is',
      mode: dto.mode ?? 'over_art',
    };
  }

  /** Ofertas na ordem do corpo: catálogo (relido) e itens digitados (foto da galeria + regras). */
  private async offerBeats(offers: SpotOfferDto[]) {
    const typedAt = offers.flatMap((o, i) => (o.galleryImageId ? [i] : []));
    const typed = await this.gallery.resolveItems(
      typedAt.map((i) => offers[i] as Required<SpotOfferDto>),
      typedAt,
    );
    const catalog = await this.resolveProducts(
      offers.flatMap((o) => (o.productId ? [o.productId] : [])),
    );
    const all: SpotOfferBeat[] = [];
    const catalogBeats = buildOfferBeats(catalog, () => randomUUID()) as SpotOfferBeat[];
    offers.forEach((offer, index) => {
      all.push(
        offer.galleryImageId
          ? buildTypedOfferBeat(randomUUID(), typed[typedAt.indexOf(index)])
          : catalogBeats.shift(),
      );
    });
    return { all, catalog };
  }

  private async resolveArt(userId: string, dto: CreateSpotDto) {
    const asset = await this.art.findOwned(userId, dto.artAssetId).catch(() => {
      throw artNotFound();
    });
    let source = null;
    if (dto.sourceArt) {
      const loaded = await this.fromArt
        .loadSource(dto.sourceArt.kind, dto.sourceArt.id)
        .catch(() => {
          throw artNotFound();
        });
      source = {
        kind: dto.sourceArt.kind,
        id: loaded.id,
        pageIndex: dto.sourceArt.pageIndex ?? 0,
        snapshotHash: createHash('sha256').update(JSON.stringify(loaded.payload)).digest('hex'),
      };
    }
    return {
      assetId: asset.id,
      widthPx: asset.width as number,
      heightPx: asset.height as number,
      aspectRatio: (asset.metadata as { aspectRatio: never }).aspectRatio,
      hash: asset.contentHash as string,
      source,
    };
  }

  private async resolveProducts(ids: string[]) {
    const found = [];
    for (const productId of ids) {
      try {
        found.push(await this.products.findOne(productId));
      } catch {
        throw new SpotRuleError(
          'SPOT_OFFER_PRODUCT_NOT_FOUND',
          'Um dos produtos escolhidos não existe mais no catálogo.',
          { productId },
        );
      }
    }
    return found;
  }
}

/** Arte do Chroma: os cartões estão ligados a produtos, item digitado não vale (422). */
function assertCatalogOnly(offers: SpotOfferDto[]): void {
  const itemIndex = offers.findIndex((o) => o.galleryImageId);
  if (itemIndex < 0) return;
  throw new SpotRuleError(
    'SPOT_OFFER_SOURCE_NOT_ALLOWED',
    'Com a arte do Chroma, as ofertas vêm do catálogo: item digitado não vale aqui.',
    { itemIndex },
  );
}
