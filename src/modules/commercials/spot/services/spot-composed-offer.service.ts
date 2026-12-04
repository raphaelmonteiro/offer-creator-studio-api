import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { assertComposedOperationAllowed } from '../domain/spot-composed-operations';
import { planComposedOffer } from '../domain/spot-composed-offer-plan';
import { composedArtUsed } from '../domain/spot-composed-upload-errors';
import { parseOperationParams } from '../domain/spot-operation-params';
import { claimComposedUpload } from './spot-composed-upload-claim';
import { findComposedUpload } from './spot-composed-upload-lookup';
import { OperationContext, SpotOperationsService } from './spot-operations.service';
import { SpotSpeechOperationService } from './spot-speech-operation.service';

/**
 * `update_offer` do spot composto no `confirm` (D-19): relê o upload da arte recapturada (de outro spot é 404, já usado
 * é 422), confere de novo contra o descritor da versão corrente e cria a versão N+1 com a arte, o descritor e o hash novos
 * (a anterior fica). Card falado com a fala mudada segue o caminho de hoje (compila, confere por STT e produz o clipe
 * novo); o resto só remonta com a tomada da versão atual, 0 crédito. O uso único é gravado na transação da versão
 * nova, logo depois de a cotação ser consumida: quem perde a corrida do upload desfaz tudo e recebe 422.
 */
@Injectable()
export class SpotComposedOfferService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly speech: SpotSpeechOperationService,
    private readonly operations: SpotOperationsService,
  ) {}

  /** `false` = outra confirmação da mesma cotação venceu (o chamador devolve o replay). */
  async confirm(ctx: OperationContext): Promise<boolean> {
    const params = parseOperationParams('update_offer', ctx.quote.params);
    if (params.operation !== 'update_offer')
      throw new Error('update_offer: parâmetros inesperados');
    assertComposedOperationAllowed(ctx.document, params);
    const { spot } = ctx;
    const upload = await findComposedUpload(
      this.dataSource,
      spot.userId,
      spot.id,
      params.composedArtUploadId,
    );
    const plan = planComposedOffer(ctx.document, upload, params.offerBeatId);
    const useOnce = async (manager: EntityManager): Promise<void> => {
      if (!(await claimComposedUpload(manager, spot.userId, params.composedArtUploadId))) {
        throw composedArtUsed();
      }
    };
    return plan.speechChanged
      ? this.speech.confirmDocument(ctx, plan.document, useOnce)
      : this.operations.reassemble(ctx, plan.document, useOnce);
  }
}
