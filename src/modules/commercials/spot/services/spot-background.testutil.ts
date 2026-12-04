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

/** A fila simulada: guarda o job publicado e falha, uma vez que `publishFails.message` esteja posta, com essa mensagem. */
function fakeQueue(world: Pick<BackgroundWorld, 'events' | 'published' | 'publishFails'>) {
  return {
    publish: jest.fn(async (name: string, data: unknown, options: Record<string, unknown>) => {
      if (world.publishFails.message) throw new Error(world.publishFails.message);
      world.events.push('publish');
      world.published.push({ queue: name, data, options });
      return 'job';
    }),
  };
}

/** Os repositórios em memória do rascunho e das gerações, como o pedido os lê e grava. */
function fakeRepositories(
  world: Pick<BackgroundWorld, 'drafts' | 'backgrounds' | 'events' | 'draftId'>,
) {
  const { drafts, backgrounds, events, draftId } = world;
  return new Map<unknown, unknown>([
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
}

/** O `DataSource` simulado: o `transaction` serializa as transações (o `FOR UPDATE` no rascunho) e desfaz as gravações quando a função falha. */
function fakeDataSource(
  world: Pick<BackgroundWorld, 'backgrounds' | 'events'>,
  repositories: Map<unknown, unknown>,
): DataSource {
  const { backgrounds, events } = world;
  const manager = {
    getRepository: (entity: unknown) => repositories.get(entity),
    update: async (_entity: unknown, where: Where, patch: Partial<McSpotComposeBackground>) => {
      const hit = backgrounds.filter((row) => matches(row as never, where));
      hit.forEach((row) => Object.assign(row, patch));
      return { affected: hit.length };
    },
  };
  let turn: Promise<unknown> = Promise.resolve();
  return {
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
}

/**
 * O mundo do pedido de fundo em memória: um rascunho do usuário, o repositório das gerações, a fila simulada e um
 * `transaction` que serializa as transações (o que o `FOR UPDATE` no rascunho faz) e desfaz as gravações quando a
 * função falha. A corrida real fica para o banco de e2e.
 */
export function backgroundWorld(draft: Partial<McSpotComposeDraft> = {}): BackgroundWorld {
  const draftId = randomUUID();
  const state = {
    drafts: [{ id: draftId, userId: USER, spotId: null, ...draft }] as McSpotComposeDraft[],
    backgrounds: [] as McSpotComposeBackground[],
    events: [] as string[],
    published: [] as BackgroundWorld['published'],
    publishFails: { message: null } as BackgroundWorld['publishFails'],
    draftId,
  };
  const repositories = fakeRepositories(state);
  return {
    ...state,
    dataSource: fakeDataSource(state, repositories),
    queue: fakeQueue(state),
    config: composeConfigFixture(),
  };
}
