import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { assertComposeRules } from '../domain/spot-compose-document-rules';
import type { SpotComposedConfig } from '../domain/spot-compose-config';
import type { SpotComposeDescriptor } from '../domain/spot-compose-descriptor';
import type { SpotComposeMissingRef } from '../domain/spot-compose-missing-ref';
import type { SpotComposeRuleContext } from '../domain/spot-compose-rule-context';
import { SpotRuleError } from '../domain/spot-errors';
import {
  SPOT_COMPOSE_CONTEXT_LOADERS,
  SPOT_COMPOSE_REFERENCE_CHECKS,
  SpotComposeContextLoader,
  SpotComposeReferenceCheck,
} from './spot-compose-tokens';

/** O descritor a conferir, de quem, de qual rascunho (`null` no `POST` sem rascunho e no `validate`) e contra qual salvo. */
export interface SpotComposeEvaluationInput {
  userId: string;
  draftId: string | null;
  document: SpotComposeDescriptor;
  /** O descritor já salvo (`null` sem rascunho): o limite de fundos gerados só recusa id novo. */
  saved: SpotComposeDescriptor | null;
  config: SpotComposedConfig;
}

/** A chave de `details` de cada tipo de referência no 404 (como as respostas do spot de hoje). */
const REF_ID_KEY: Record<SpotComposeMissingRef['kind'], string> = {
  gallery_image: 'galleryImageId',
  client: 'clientId',
  kit: 'kitId',
  background: 'backgroundId',
};

/**
 * O descritor contra o mundo, nos passos 6 a 8 do salvamento (design "Ordem de checagem"): carga do contexto (D-31),
 * regras do descritor (422) e referências (404). A leitura roda a carga e as referências sem recusar.
 */
@Injectable()
export class SpotComposeEvaluationService {
  constructor(
    @Inject(SPOT_COMPOSE_CONTEXT_LOADERS) private readonly loaders: SpotComposeContextLoader[],
    @Inject(SPOT_COMPOSE_REFERENCE_CHECKS) private readonly checks: SpotComposeReferenceCheck[],
  ) {}

  /** Salvar, criar com `document` e `validate`: contexto, regras (422) e referências (404, a primeira que falta). */
  async assertValid(input: SpotComposeEvaluationInput): Promise<SpotComposeRuleContext> {
    const loaded = await this.assertRules(input);
    const [first] = await this.missingRefs(input, loaded);
    if (first) throw refNotFound(first);
    return loaded;
  }

  /**
   * Só o contexto e as regras (422), sem as referências (404): a arte recapturada do preço mudou, onde as referências do
   * descritor novo são as do congelado e o servidor não lê nenhuma delas (a arte chega nos planos).
   */
  async assertRules(
    input: Omit<SpotComposeEvaluationInput, 'draftId'>,
  ): Promise<SpotComposeRuleContext> {
    const loaded = await this.load(input);
    assertComposeRules(input.document, { ...loaded, config: input.config, saved: input.saved });
    return loaded;
  }

  /**
   * Ler: contexto e referências sem recusar; o que falta volta em `missingRefs`. Uma recusa de regra de uma checagem
   * (`BIBLE_NOT_APPROVED`) não derruba a leitura: quem a diz é o salvamento.
   */
  async inspect(
    input: SpotComposeEvaluationInput,
  ): Promise<{ loaded: SpotComposeRuleContext; missingRefs: SpotComposeMissingRef[] }> {
    const loaded = await this.load(input);
    return { loaded, missingRefs: await this.missingRefs(input, loaded, true) };
  }

  private async load(
    input: Pick<SpotComposeEvaluationInput, 'userId' | 'document'>,
  ): Promise<SpotComposeRuleContext> {
    const parts = await Promise.all(
      this.loaders.map((loader) => loader.load({ userId: input.userId, document: input.document })),
    );
    return Object.assign({}, ...parts) as SpotComposeRuleContext;
  }

  private async missingRefs(
    input: SpotComposeEvaluationInput,
    loaded: SpotComposeRuleContext,
    lenient = false,
  ): Promise<SpotComposeMissingRef[]> {
    const ctx = { userId: input.userId, draftId: input.draftId, document: input.document, loaded };
    const found = await Promise.all(
      this.checks.map((check) =>
        check.check(ctx).catch((err: unknown) => {
          if (lenient && err instanceof SpotRuleError) return [];
          throw err;
        }),
      ),
    );
    return found.flat();
  }
}

function refNotFound(ref: SpotComposeMissingRef): NotFoundException {
  return new NotFoundException({
    code: ref.notFound.code,
    message: ref.notFound.message,
    details: { [REF_ID_KEY[ref.kind]]: ref.id, blockId: ref.blockId, elementId: ref.elementId },
  });
}
