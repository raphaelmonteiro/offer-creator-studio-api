import type { SpotComposeDescriptor } from '../domain/spot-compose-descriptor';
import type { SpotComposeMissingRef } from '../domain/spot-compose-missing-ref';
import type { SpotComposeRuleContext } from '../domain/spot-compose-rule-context';

/**
 * Os três pontos de extensão do modo "Compor a peça" que dependem do Nest (D-24; os outros dois, `SPOT_COMPOSE_DOCUMENT_RULES`
 * e `SPOT_COMPOSE_ISSUE_RULES`, são listas puras do domínio). Cada token entrega uma lista de provedores, na ordem de
 * execução; as changes 58 a 61 acrescentam o provedor delas na fábrica de `spot-compose.providers.ts`.
 */
export const SPOT_COMPOSE_REFERENCE_CHECKS = 'SPOT_COMPOSE_REFERENCE_CHECKS';
export const SPOT_COMPOSE_CONTEXT_LOADERS = 'SPOT_COMPOSE_CONTEXT_LOADERS';
export const SPOT_COMPOSE_DRAFT_AFTER_DELETE = 'SPOT_COMPOSE_DRAFT_AFTER_DELETE';

/** Confere as referências do descritor (foto, cliente, kit...) e devolve as que faltam; `loaded` é o contexto já carregado. */
export interface SpotComposeReferenceCheck {
  check(ctx: {
    userId: string;
    draftId: string | null;
    document: SpotComposeDescriptor;
    loaded: SpotComposeRuleContext;
  }): Promise<SpotComposeMissingRef[]>;
}

/** Carrega o que as regras leem do mundo. Id inexistente devolve `null` na chave do carregador, sem erro. */
export interface SpotComposeContextLoader {
  load(ctx: {
    userId: string;
    document: SpotComposeDescriptor;
  }): Promise<Partial<SpotComposeRuleContext>>;
}

/** Roda depois do commit do `DELETE`; uma falha vai para o log e não muda o 200. */
export interface SpotComposeDraftAfterDelete {
  afterDelete(draftId: string): Promise<void>;
}
