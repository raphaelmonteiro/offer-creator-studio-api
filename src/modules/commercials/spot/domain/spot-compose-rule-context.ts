import type { SpotCharacterRuleContext } from './spot-character-rule-context';
import type { SpotComposeDescriptor } from './spot-compose-descriptor';
import type { SpotComposedConfig } from './spot-compose-config';

/** Cliente carregado para as regras (D-31): `hasLogo` é `logoUrl` nem nulo nem vazio. */
export interface SpotComposeClientContext {
  id: string;
  hasLogo: boolean;
}

/**
 * O que os carregadores de `SPOT_COMPOSE_CONTEXT_LOADERS` juntam antes das regras. Cada chave tem um dono; a 56 traz
 * `client` (`null` sem `clientId` ou com o cliente apagado), a 60 acrescentou `galleryUrls` e a 61 acrescentou `character`.
 */
export interface SpotComposeRuleContext {
  client: SpotComposeClientContext | null;
  /** O `url` de cada foto de card que ainda está na galeria, por `galleryImageId`; a que sumiu não tem chave (D-28 da 60). */
  galleryUrls: Map<string, string>;
  /** `null`: sem bloco de personagem, ou kit ou ficha que não existe (ou em rascunho); ausente: carregador não rodou. */
  character?: SpotCharacterRuleContext | null;
}

/** Regra do descritor: lança `SpotRuleError` (422) na primeira violação; pura (sem I/O). */
export type SpotComposeDocumentRule = (
  descriptor: SpotComposeDescriptor,
  ctx: SpotComposeDocumentRuleContext,
) => void;

/** Entrada de cada regra de `SPOT_COMPOSE_DOCUMENT_RULES`: o contexto carregado, a configuração e o descritor salvo (`null` sem rascunho). */
export type SpotComposeDocumentRuleContext = SpotComposeRuleContext & {
  config: SpotComposedConfig;
  saved: SpotComposeDescriptor | null;
};
