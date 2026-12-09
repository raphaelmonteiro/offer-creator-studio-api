import type { SpotTier } from '../entities/mc-spot.entity';
import type { SpotComposeDescriptor } from './spot-compose-descriptor';
import type { SpotComposedConfig } from './spot-compose-config';
import type { SpotComposeMissingRef } from './spot-compose-missing-ref';
import type { SpotComposeRuleContext } from './spot-compose-rule-context';
import type { SpotPreset } from './spot-document';

/**
 * Partes da tela do compositor a que uma pendência aponta: o fundo (1), o cliente (2, que é também o topo), as ofertas (3),
 * o rodapé (4) e o personagem (5). `null` para qualidade e gesto, que não são parte da peça.
 */
export const SPOT_COMPOSE_PARTS = {
  background: 1,
  client: 2,
  offers: 3,
  footer: 4,
  character: 5,
  /** A fala não tem bloco: é uma seção própria da tela. */
  speech: 6,
} as const;

/**
 * Pendência da peça. Com `blocksCreate` ela impede criar o vídeo (só o que o vídeo não tem como dispensar: personagem,
 * fala, duração máxima, teto de custo e arquivos que sumiram); sem ele é um aviso. `canCreate` é "nenhuma bloqueia".
 * Nenhuma impede guardar o rascunho.
 */
export interface SpotComposeIssue {
  code: string;
  part: number | null;
  blockId: string | null;
  elementId: string | null;
  field: string | null;
  message: string;
  blocksCreate: boolean;
}

/** Entrada de cada regra de `SPOT_COMPOSE_ISSUE_RULES`: o descritor, a qualidade e o gesto guardados e o contexto carregado. */
export type SpotComposeIssueInput = SpotComposeRuleContext & {
  document: SpotComposeDescriptor;
  tier: SpotTier;
  preset: SpotPreset;
  config: SpotComposedConfig;
  missingRefs: SpotComposeMissingRef[];
};

/** Regra de pendência: pura, devolve zero ou mais pendências. */
export type SpotComposeIssueRule = (input: SpotComposeIssueInput) => SpotComposeIssue[];

type Where = Partial<Pick<SpotComposeIssue, 'part' | 'blockId' | 'elementId' | 'field'>>;

/** Uma pendência que bloqueia a criação do vídeo, com o que o `where` não disser como `null`. */
export function composeIssue(code: string, message: string, where: Where = {}): SpotComposeIssue {
  return {
    code,
    part: where.part ?? null,
    blockId: where.blockId ?? null,
    elementId: where.elementId ?? null,
    field: where.field ?? null,
    message,
    blocksCreate: true,
  };
}

/** Um aviso: aparece na parte e não impede criar o vídeo. */
export function composeWarning(code: string, message: string, where: Where = {}): SpotComposeIssue {
  return { ...composeIssue(code, message, where), blocksCreate: false };
}
