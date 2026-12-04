import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type { SpotComposedConfig } from '../domain/spot-compose-config';
import type { SpotComposeDescriptor } from '../domain/spot-compose-descriptor';
import { composeDescriptorHash } from '../domain/spot-compose-descriptor-hash';
import { composeErrorToHttp } from '../domain/spot-compose-errors';
import type { SpotComposedArtRequest } from '../domain/spot-composed-art-body';
import { composedCardChange, SpotComposedCardChange } from '../domain/spot-composed-card-change';
import { composedOnly } from '../domain/spot-composed-recapture-errors';
import {
  SPOT_COMPOSED_UPLOAD_META_KEY,
  SpotComposedUploadMeta,
} from '../domain/spot-composed-upload-meta';
import { migrateSpotDocument } from '../domain/spot-document.migrations';
import { SpotComposedArt } from '../domain/spot-composed-art';
import { checkComposedArt } from './spot-composed-art-check';
import {
  SpotComposedArtAssetsService,
  SpotComposedStoredArt,
} from './spot-composed-art-assets.service';
import { parseComposeDocument } from './spot-compose-draft.service';
import { SpotComposeEvaluationService } from './spot-compose-evaluation.service';
import { currentVersionOf, findOwnedSpot } from './spot-lookup';

/** O que a rota responde: o id da arte recapturada (de uso único), o card que mudou e se ele é falado. */
export interface SpotComposedArtUploadResult {
  uploadId: string;
  cardId: string;
  spoken: boolean;
}

/** O metadado do plano de trás: o descritor novo e o hash, o card, os planos gravados e o uso único em aberto. */
function uploadMetaOf(args: {
  spotId: string;
  change: SpotComposedCardChange;
  descriptor: SpotComposeDescriptor;
  stored: SpotComposedStoredArt;
}): SpotComposedUploadMeta {
  const { spotId, change, descriptor, stored } = args;
  return {
    spotId,
    ...change,
    descriptor,
    descriptorHash: composeDescriptorHash(descriptor),
    backAssetId: stored.back.assetId,
    foregroundAssetId: stored.front?.assetId ?? null,
    flatAssetId: stored.flat.assetId,
    flatHash: stored.flat.hash,
    usedAt: null,
  };
}

/**
 * `POST /commercials/spots/:id/composed-art` (change 62, D-19): a arte que a tela recapturou depois de mudar um card.
 * Nesta ordem, e sem gravar nada antes da última recusa: spot do usuário (404), só composto (422 `SPOT_COMPOSED_ONLY`),
 * estrutura do descritor (400), regras e referências da 56 (422, 404), a mudança de um card só (422
 * `SPOT_COMPOSED_CHANGE_INVALID`, `SPOT_OFFER_UNCHANGED`) e a arte como na criação (400, 422 `SPOT_COMPOSE_ART_MISMATCH`).
 * Só então grava os arquivos e, numa transação, as linhas da arte; o descritor novo e o uso único ficam no metadado
 * do plano de trás (`SpotComposedUploadMeta`), e o `uploadId` é o id dessa linha. Não cria versão, não cota e não chama o
 * motor: quem usa a arte é o `update_offer`. Cada pedido válido gera um `uploadId` novo (PV-13).
 */
@Injectable()
export class SpotComposedArtUploadService {
  private readonly logger = new Logger(SpotComposedArtUploadService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly evaluation: SpotComposeEvaluationService,
    private readonly art: SpotComposedArtAssetsService,
  ) {}

  async upload(
    userId: string,
    spotId: string,
    request: SpotComposedArtRequest,
    config: SpotComposedConfig,
  ): Promise<SpotComposedArtUploadResult> {
    const written: { stored: SpotComposedStoredArt | null } = { stored: null };
    try {
      const composed = await this.composedOf(userId, spotId);
      const descriptor = parseComposeDocument(request.descriptor);
      await this.evaluation.assertValid({
        userId,
        draftId: null,
        document: descriptor,
        saved: composed.descriptor,
        config,
      });
      const change = composedCardChange(composed.descriptor, descriptor);
      await checkComposedArt(descriptor, request);
      const stored = await this.art.write(userId, request);
      written.stored = stored;
      const meta = uploadMetaOf({ spotId, change, descriptor, stored });
      const origin = {
        userId,
        draftId: composed.draftId,
        format: descriptor.format,
        descriptorHash: meta.descriptorHash,
      };
      await this.dataSource.transaction((manager) =>
        this.art.register(
          manager,
          { ...origin, backMetadata: { [SPOT_COMPOSED_UPLOAD_META_KEY]: meta } },
          stored,
        ),
      );
      return { uploadId: stored.back.assetId, ...change };
    } catch (err) {
      await this.discard(written.stored);
      throw composeErrorToHttp(err);
    }
  }

  /** O que o spot composto guarda da peça na versão corrente; spot de outro modo é 422 `SPOT_COMPOSED_ONLY`. */
  private async composedOf(userId: string, spotId: string): Promise<SpotComposedArt> {
    const spot = await findOwnedSpot(this.dataSource, userId, spotId);
    const version = await currentVersionOf(this.dataSource, spot);
    const { art } = migrateSpotDocument(version.document);
    if (art.kind !== 'composed' || !art.composed) throw composedOnly();
    return art.composed;
  }

  /** Apaga os arquivos de um pedido que falhou; uma falha ao apagar só vai para o log (o erro que chega à rota é o do pedido). */
  private async discard(stored: SpotComposedStoredArt | null): Promise<void> {
    if (!stored) return;
    try {
      await this.art.discard(stored);
    } catch (err) {
      this.logger.warn(`Arquivos da arte não apagados: ${(err as Error).message}`);
    }
  }
}
