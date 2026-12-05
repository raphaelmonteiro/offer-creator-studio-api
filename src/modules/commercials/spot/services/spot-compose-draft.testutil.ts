import { HttpException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DataSource, FindOperator } from 'typeorm';
import { Client } from '../../../clients/entities/client.entity';
import { GalleryImage } from '../../../gallery/entities/gallery-image.entity';
import { McCharacterKit } from '../../entities/mc-character-kit.entity';
import {
  COMPOSE_IDS,
  composeBlock,
  composeDescriptorFixture,
} from '../domain/spot-compose-descriptor.testutil';
import { composeConfigFixture } from '../domain/spot-compose-rules.testutil';
import { McCharacterBibleVersion } from '../entities/mc-character-bible-version.entity';
import { McSpotComposeDraft } from '../entities/mc-spot-compose-draft.entity';
import { SpotComposeClientContextLoader } from './spot-compose-client-context.loader';
import { SpotComposeClientRefCheck } from './spot-compose-client-ref.check';
import { SpotComposeDraftSaveService } from './spot-compose-draft-save.service';
import { SpotComposeDraftService } from './spot-compose-draft.service';
import { SpotComposeEvaluationService } from './spot-compose-evaluation.service';
import { SpotComposeGalleryContextLoader } from './spot-compose-gallery-context.loader';
import { SpotComposeGalleryRefCheck } from './spot-compose-gallery-ref.check';
import { SpotComposeKitRefCheck } from './spot-compose-kit-ref.check';
import type {
  SpotComposeContextLoader,
  SpotComposeDraftAfterDelete,
  SpotComposeReferenceCheck,
} from './spot-compose-tokens';

export const USER = '00000000-0000-4000-8000-0000000000a1';

/** O `url` que a galeria simulada devolve para a foto `id` (o que `galleryImageUrls` da resposta deve trazer). */
export const fakeGalleryUrl = (id: string): string => `http://cdn/${id}.jpg`;

/** O `url` de cada uma das seis fotos do descritor de teste, por `galleryImageId` (o `galleryImageUrls` esperado do rascunho de teste). */
export function composeFixtureGalleryUrls(): Record<string, string> {
  return Object.fromEntries(
    [1, 2, 3, 4, 5, 6].map((n) => [COMPOSE_IDS.image(n), fakeGalleryUrl(COMPOSE_IDS.image(n))]),
  );
}
export const OTHER_USER = '00000000-0000-4000-8000-0000000000a2';

/** Um `where` simples do TypeORM aplicado a um objeto: igualdade por campo e `IsNull()`. */
function matches(row: Record<string, unknown>, where: Record<string, unknown>): boolean {
  return Object.entries(where).every(([key, expected]) =>
    expected instanceof FindOperator
      ? expected.type === 'isNull' && row[key] == null
      : row[key] === expected,
  );
}

/** O repositório do rascunho em memória: o que o serviço usa, com o índice único de `(userId, creationKey)`. */
function draftRepository(rows: McSpotComposeDraft[]) {
  const sorted = (items: McSpotComposeDraft[], order?: Record<string, 'ASC' | 'DESC'>) =>
    order?.updatedAt === 'DESC'
      ? [...items].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
      : items;
  return {
    findOneBy: async (where: Record<string, unknown>) =>
      rows.find((row) => matches(row as never, where)) ?? null,
    findAndCount: async (opts: {
      where: Record<string, unknown>;
      order?: Record<string, 'ASC' | 'DESC'>;
      skip: number;
      take: number;
    }): Promise<[McSpotComposeDraft[], number]> => {
      const all = sorted(
        rows.filter((row) => matches(row as never, opts.where)),
        opts.order,
      );
      return [all.slice(opts.skip, opts.skip + opts.take), all.length];
    },
    update: async (where: Record<string, unknown>, patch: Partial<McSpotComposeDraft>) => {
      const row = rows.find((other) => matches(other as never, where));
      if (row) Object.assign(row, patch);
      return { affected: row ? 1 : 0 };
    },
    create: (fields: Partial<McSpotComposeDraft>) =>
      ({ id: randomUUID(), ...fields }) as McSpotComposeDraft,
    save: async (row: McSpotComposeDraft) => {
      if (
        rows.some((other) => other.userId === row.userId && other.creationKey === row.creationKey)
      ) {
        throw Object.assign(new Error('duplicate key'), { code: '23505' });
      }
      rows.push(row);
      return row;
    },
  };
}

/** O repositório da galeria em memória: `findBy({ id: In(ids) })` devolve as fotos que existem, com o `fakeGalleryUrl`; `onQuery` conta cada consulta. */
export function galleryRepository(images: Set<string>, onQuery: () => void) {
  return {
    findBy: async (where: { id: { value: string[] } }) => {
      onQuery();
      return where.id.value
        .filter((id) => images.has(id))
        .map((id) => ({ id, url: fakeGalleryUrl(id) }));
    },
  };
}

export interface ComposeWorld {
  /** As linhas de `mc_spot_compose_drafts`. */
  drafts: McSpotComposeDraft[];
  /** Ids de foto que existem na galeria. */
  images: Set<string>;
  clients: Map<string, { id: string; logoUrl: string | null }>;
  kits: Map<string, { id: string; userId: string }>;
  bibles: Array<{ id: string; kitId: string; version: number; status: string }>;
  /** Quantas vezes cada tabela foi consultada. */
  queries: { client: number; gallery: number; kit: number; bible: number };
  events: string[];
  dataSource: DataSource;
  evaluation: SpotComposeEvaluationService;
  service: SpotComposeDraftService;
  saver: SpotComposeDraftSaveService;
  config: ReturnType<typeof composeConfigFixture>;
}

/** O que o teste acrescenta aos pontos de extensão do mundo: carregadores, checagens e provedores de "depois de apagar". */
export interface ComposeWorldExtra {
  loaders?: SpotComposeContextLoader[];
  checks?: SpotComposeReferenceCheck[];
  afterDelete?: SpotComposeDraftAfterDelete[];
}

/** O que o teste lê e muda no mundo; os repositórios simulados e o `DataSource` leem o mesmo estado. */
type ComposeWorldData = Pick<
  ComposeWorld,
  'drafts' | 'images' | 'clients' | 'kits' | 'bibles' | 'queries' | 'events'
>;

/** O estado inicial: nenhum rascunho e tudo o que o descritor de teste referencia existindo. */
function initialWorldData(): ComposeWorldData {
  const fixture = composeDescriptorFixture();
  const character = composeBlock(fixture, 'character');
  return {
    drafts: [],
    images: new Set(composeBlock(fixture, 'offers').cards.map((card) => card.galleryImageId)),
    clients: new Map([
      [COMPOSE_IDS.client, { id: COMPOSE_IDS.client, logoUrl: 'http://cdn/logo.png' }],
    ]),
    kits: new Map([[character.kitId, { id: character.kitId, userId: USER }]]),
    bibles: [
      {
        id: randomUUID(),
        kitId: character.kitId,
        version: character.bibleVersion,
        status: 'approved',
      },
    ],
    queries: { client: 0, gallery: 0, kit: 0, bible: 0 },
    events: [],
  };
}

/** Os repositórios por entidade (rascunho, galeria, cliente, kit e ficha), que contam as consultas em `queries`. */
function lookupRepositories(data: ComposeWorldData): Map<unknown, unknown> {
  const { drafts, images, clients, kits, bibles, queries } = data;
  return new Map<unknown, unknown>([
    [McSpotComposeDraft, draftRepository(drafts)],
    [GalleryImage, galleryRepository(images, () => queries.gallery++)],
    [
      Client,
      {
        findOneBy: async ({ id }: { id: string }) => {
          queries.client++;
          return clients.get(id) ?? null;
        },
      },
    ],
    [
      McCharacterKit,
      {
        findOneBy: async ({ id }: { id: string }) => {
          queries.kit++;
          return kits.get(id) ?? null;
        },
      },
    ],
    [
      McCharacterBibleVersion,
      {
        findOneBy: async (where: { kitId: string; version: number }) => {
          queries.bible++;
          return (
            bibles.find(
              (bible) => bible.kitId === where.kitId && bible.version === where.version,
            ) ?? null
          );
        },
      },
    ],
  ]);
}

/** O `DataSource` simulado: `getRepository` por entidade e `transaction`, que repassa um `manager` com `delete`. */
function fakeDataSource(
  repos: Map<unknown, unknown>,
  { drafts, events }: Pick<ComposeWorldData, 'drafts' | 'events'>,
): DataSource {
  return {
    getRepository: (entity: unknown) => repos.get(entity),
    transaction: async (fn: (manager: unknown) => unknown) => {
      const result = await fn({
        delete: async (_entity: unknown, where: { id: string }) => {
          const at = drafts.findIndex((row) => row.id === where.id);
          if (at >= 0) drafts.splice(at, 1);
          events.push('deleted');
          return { affected: at >= 0 ? 1 : 0 };
        },
      });
      events.push('commit');
      return result;
    },
  } as unknown as DataSource;
}

/**
 * O mundo do rascunho em memória: o `DataSource` simulado (repositórios por entidade, `transaction` que repassa o
 * `manager`), o descritor de teste com tudo o que ele referencia existindo (as 6 fotos, o cliente com logo, o kit do
 * usuário com a ficha 3 `approved`) e os serviços reais por cima. `extra` acrescenta carregadores, checagens e
 * provedores de "depois de apagar".
 */
export function composeWorld(extra: ComposeWorldExtra = {}): ComposeWorld {
  const data = initialWorldData();
  const dataSource = fakeDataSource(lookupRepositories(data), data);
  const evaluation = new SpotComposeEvaluationService(
    [
      new SpotComposeClientContextLoader(dataSource),
      new SpotComposeGalleryContextLoader(dataSource),
      ...(extra.loaders ?? []),
    ],
    [
      new SpotComposeGalleryRefCheck(),
      new SpotComposeClientRefCheck(),
      new SpotComposeKitRefCheck(dataSource),
      ...(extra.checks ?? []),
    ],
  );
  const service = new SpotComposeDraftService(dataSource, evaluation, extra.afterDelete ?? []);
  const saver = new SpotComposeDraftSaveService(dataSource, service, evaluation);
  return { ...data, dataSource, evaluation, service, saver, config: composeConfigFixture() };
}

/** O corpo de criar com o descritor de teste, como a tela o manda (campos opcionais já com valor). */
export function createBody(over: Record<string, unknown> = {}) {
  return { creationKey: randomUUID(), document: composeDescriptorFixture(), ...over };
}

/** A recusa HTTP de uma chamada: o status e o corpo (`{ code, message, details }`); falha se a chamada passa. */
export async function httpFailure(
  call: Promise<unknown>,
): Promise<{ status: number; body: Record<string, unknown> }> {
  try {
    await call;
  } catch (err) {
    if (err instanceof HttpException)
      return { status: err.getStatus(), body: err.getResponse() as Record<string, unknown> };
    throw err;
  }
  throw new Error('a chamada deveria ter sido recusada');
}
