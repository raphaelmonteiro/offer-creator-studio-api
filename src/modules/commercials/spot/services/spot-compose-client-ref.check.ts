import { Injectable } from '@nestjs/common';
import { composeBlocksOf } from '../domain/spot-compose-blocks-of';
import type { SpotComposeDescriptor } from '../domain/spot-compose-descriptor';
import type { SpotComposeMissingRef } from '../domain/spot-compose-missing-ref';
import type { SpotComposeRuleContext } from '../domain/spot-compose-rule-context';
import type { SpotComposeReferenceCheck } from './spot-compose-tokens';
import { CLIENT_NOT_FOUND_ERROR } from './spot-piece-client';

/**
 * O cliente da peça existe: com `clientId` e `loaded.client` nulo, falta o cliente (a consulta é do carregador, não
 * se faz outra). O logo do topo, quando há, é o elemento que o guarda.
 */
@Injectable()
export class SpotComposeClientRefCheck implements SpotComposeReferenceCheck {
  async check(ctx: {
    document: SpotComposeDescriptor;
    loaded: SpotComposeRuleContext;
  }): Promise<SpotComposeMissingRef[]> {
    const clientId = ctx.document.clientId;
    if (!clientId || ctx.loaded.client) return [];
    const [header] = composeBlocksOf(ctx.document, 'header');
    const logo = header?.elements.find((element) => element.kind === 'logo');
    return [
      {
        kind: 'client',
        id: clientId,
        blockId: header?.id ?? null,
        elementId: logo?.id ?? null,
        notFound: CLIENT_NOT_FOUND_ERROR,
      },
    ];
  }
}
