import { randomUUID } from 'crypto';
import { DataSource, FindOperator } from 'typeorm';
import { McSpotComposeBackground } from '../entities/mc-spot-compose-background.entity';
import { McSpotComposeDraft } from '../entities/mc-spot-compose-draft.entity';
import { composeConfigFixture } from '../domain/spot-compose-rules.testutil';
import { OTHER_USER, USER } from './spot-compose-draft.testutil';

export { OTHER_USER, USER };

type Where = Record<string, unknown>;

/** Um `where` simples do TypeORM aplicado a um objeto: igualdade por campo e `LessThan`. */
function matches(row: Record<string, unknown>, where: Where): boolean {
  return Object.entries(where).every(([key, expected]) => {
    if (!(expected instanceof FindOperator)) return row[key] === expected;
    return expected.type === 'lessThan' && (row[key] as Date) < (expected.value as Date);
  });
}

/** Uma tentativa de fundo de teste (gerando, sem arquivo), com o que `over` mudar. */
export function backgroundRow(
  over: Partial<McSpotComposeBackground> & { draftId: string },
): McSpotComposeBackground {
  return {
    id: randomUUID(),
    userId: USER,
    requestKey: randomUUID(),
    format: '9:16',
    prompt: 'Raios de sol verdes',
    status: 'generating',
    failureCode: null,
    imageUrl: null,
    thumbUrl: null,
    width: null,
    height: null,
    provider: null,
    model: null,
    estimatedUsd: 0,
    actualUsd: null,
    paidCallStartedAt: null,
    ledgerCallId: null,
    createdAt: new Date(),
    finishedAt: null,
    ...over,
  };
}

export interface BackgroundWorld {
  drafts: McSpotComposeDraft[];
  backgrounds: McSpotComposeBackground[];
  /** O que aconteceu, em ordem: `lock`, `insert`, `publish`, `commit` ou `rollback`. */
  events: string[];
  /** Os jobs publicados (fila e dado) e se saíram na transação do pedido. */
  published: Array<{ queue: string; data: unknown; options: Record<string, unknown> }>;
  /** Faz o próximo `publish` falhar com esta mensagem. */
  publishFails: { message: string | null };
  dataSource: DataSource;
  queue: { publish: jest.Mock };
  config: ReturnType<typeof composeConfigFixture>;
  draftId: string;
}

/**
 * O mundo do pedido de fundo em memória: um rascunho do usuário, o repositório das gerações, a fila simulada e um
 * `transaction` que serializa as transações (o que o `FOR UPDATE` no rascunho faz) e desfaz as gravações quando a
 * função falha. A corrida real fica para o banco de e2e.
 */
export function backgroundWorld(draft: Partial<McSpotComposeDraft> = {}): BackgroundWorld {
  const draftId = randomUUID();
  const drafts = [{ id: draftId, userId: USER, spotId: null, ...draft }] as McSpotComposeDraft[];
  const backgrounds: McSpotComposeBackground[] = [];
  const events: string[] = [];
  const published: BackgroundWorld['published'] = [];
  const publishFails: BackgroundWorld['publishFails'] = { message: null };
  const queue = {
    publish: jest.fn(async (name: string, data: unknown, options: Record<string, unknown>) => {
      if (publishFails.message) throw new Error(publishFails.message);
      events.push('publish');
      published.push({ queue: name, data, options });
      return 'job';
    }),
  };
  const repositories = new Map<unknown, unknown>([
    [
      McSpotComposeDraft,
      {
        findOne: async (opts: { where: Where; lock?: unknown }) => {
          if (opts.lock) events.push('lock');
          return drafts.find((row) => matches(row as never, opts.where)) ?? null;
        },
      },
    ],
    [
      McSpotComposeBackground,
      {
        findOneBy: async (where: Where) =>
          backgrounds.find((row) => matches(row as never, where)) ?? null,
        find: async (opts: { where: Where }) =>
          backgrounds
            .filter((row) => matches(row as never, opts.where))
            .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()),
        create: (fields: Partial<McSpotComposeBackground>) => backgroundRow({ draftId, ...fields }),
        save: async (row: McSpotComposeBackground) => {
          backgrounds.push(row);
          events.push('insert');
          return row;
        },
      },
    ],
  ]);
  const manager = {
    getRepository: (entity: unknown) => repositories.get(entity),
    update: async (_entity: unknown, where: Where, patch: Partial<McSpotComposeBackground>) => {
      const hit = backgrounds.filter((row) => matches(row as never, where));
      hit.forEach((row) => Object.assign(row, patch));
      return { affected: hit.length };
    },
  };
  let turn: Promise<unknown> = Promise.resolve();
  const dataSource = {
    manager,
    getRepository: (entity: unknown) => repositories.get(entity),
    transaction: (fn: (m: unknown) => Promise<unknown>) => {
      const run = turn.then(async () => {
        const before = backgrounds.map((row) => ({ ...row }));
        try {
          const result = await fn(manager);
          events.push('commit');
          return result;
        } catch (err) {
          backgrounds.splice(0, backgrounds.length, ...before);
          events.push('rollback');
          throw err;
        }
      });
      turn = run.catch(() => undefined);
      return run;
    },
  } as unknown as DataSource;
  return {
    drafts,
    backgrounds,
    events,
    published,
    publishFails,
    dataSource,
    queue,
    config: composeConfigFixture(),
    draftId,
  };
}
