import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { CommercialsService } from '../../commercials.service';
import { McStorageService } from '../../services/mc-storage.service';
import { composeDescriptorHash } from '../domain/spot-compose-descriptor-hash';
import type { SpotComposeVideoRequest } from '../domain/spot-compose-video-body';
import { McSpotComposeDraft } from '../entities/mc-spot-compose-draft.entity';
import { SpotBackgroundFilesService } from './spot-background-files.service';
import { SpotCharacterCoverageService } from './spot-character-coverage.service';
import { SpotClipProviderResolver } from './spot-clip-provider.resolver';
import { worldWithDraft } from './spot-compose-draft-save.testutil';
import { SpotComposeVideoChecks } from './spot-compose-video-checks';
import { SpotComposeVideoService } from './spot-compose-video.service';
import { SpotComposeVideoWriter } from './spot-compose-video-writer';
import { SpotComposedArtAssetsService } from './spot-composed-art-assets.service';
import { backPlane } from './spot-composed-art.testutil';

/** O que a transação gravou (só entra aqui no commit; uma transação que falha não deixa nada). */
export interface VideoRows {
  spots: Array<Record<string, unknown>>;
  versions: Array<Record<string, unknown>>;
  assets: Array<Record<string, unknown>>;
  events: Array<Record<string, unknown>>;
}

type Pending = VideoRows & { draftPatches: Array<[string, Partial<McSpotComposeDraft>]> };

const emptyRows = (): Pending => ({
  spots: [],
  versions: [],
  assets: [],
  events: [],
  draftPatches: [],
});

/** A trava de linha do `SELECT … FOR UPDATE`: quem pede depois espera quem pediu antes soltar. */
function rowLocks(): (id: string) => Promise<() => void> {
  const locks = new Map<string, Promise<void>>();
  return async (id) => {
    const before = locks.get(id) ?? Promise.resolve();
    let release!: () => void;
    locks.set(
      id,
      before.then(() => new Promise<void>((resolve) => (release = resolve))),
    );
    await before;
    return release;
  };
}

/** O `manager` da transação: lê o rascunho (travando quando pedem) e guarda as escritas em `pending` até o commit. */
function transactionManager(
  pending: Pending,
  drafts: McSpotComposeDraft[],
  lock: (release: () => void) => void,
  acquire: (id: string) => Promise<() => void>,
) {
  return {
    findOne: async (
      _entity: unknown,
      opts: { where: { id: string; userId: string }; lock?: unknown },
    ) => {
      if (opts.lock) lock(await acquire(opts.where.id));
      return drafts.find((d) => d.id === opts.where.id && d.userId === opts.where.userId) ?? null;
    },
    update: async (_entity: unknown, where: { id: string }, patch: object) => {
      pending.draftPatches.push([where.id, patch]);
    },
    create: (entity: { name: string }, fields: object) => ({
      id: randomUUID(),
      __kind: entity.name,
      ...fields,
    }),
    save: async (row: Record<string, unknown>) => {
      const list = row.__kind === 'McSpot' ? pending.spots : pending.versions;
      if (!list.includes(row)) list.push(row);
      return row;
    },
    insert: async (_entity: unknown, inserted: Array<Record<string, unknown>>) => {
      pending.assets.push(...inserted);
    },
    events: pending.events,
  };
}

/**
 * O `DataSource` da criação do vídeo em memória: `transaction` com um `manager` que tem a trava do rascunho (a segunda
 * transação espera a primeira acabar, como o `SELECT … FOR UPDATE`) e grava no commit; o resto (`getRepository`)
 * é o do mundo do rascunho.
 */
function videoDataSource(
  base: DataSource,
  drafts: McSpotComposeDraft[],
  rows: VideoRows,
): DataSource {
  const acquire = rowLocks();
  return {
    getRepository: (entity: unknown) => base.getRepository(entity as never),
    transaction: async (run: (manager: unknown) => Promise<unknown>) => {
      const pending = emptyRows();
      const held: Array<() => void> = [];
      try {
        const result = await run(transactionManager(pending, drafts, (r) => held.push(r), acquire));
        rows.spots.push(...pending.spots);
        rows.versions.push(...pending.versions);
        rows.assets.push(...pending.assets);
        rows.events.push(...pending.events);
        for (const [id, patch] of pending.draftPatches) {
          Object.assign(drafts.find((d) => d.id === id) as object, patch);
        }
        return result;
      } finally {
        held.forEach((release) => release());
      }
    },
  } as unknown as DataSource;
}

/**
 * A criação do vídeo com tudo em memória e os serviços de fora (render, cobertura, armazenamento) como `jest.fn`: o rascunho
 * pronto do mundo de teste (revisão 1, descritor de teste, Fazendeiro com a ficha 3 `approved`), o resolvedor de motor real
 * espiado e o serviço da arte real sobre um armazenamento que só devolve a URL.
 */
export async function videoWorld() {
  const world = await worldWithDraft(1);
  for (const bible of world.bibles) {
    Object.assign(bible, {
      masterViewAssetId: randomUUID(),
      voiceId: 'voz-fazendeiro',
      voiceDelivery: null,
      lexicon: [],
      sheet: { subject: 'Fazendeiro' },
    });
  }
  const rows: VideoRows = { spots: [], versions: [], assets: [], events: [] };
  const hooks: { failAt: { event?: Error } } = { failAt: {} };
  const dataSource = videoDataSource(world.dataSource, world.drafts, rows);
  const storage = {
    saveFile: jest.fn(async (dir: string, name: string) => `/uploads/${dir}/${name}`),
  };
  const files = { remove: jest.fn(async () => undefined) };
  const art = new SpotComposedArtAssetsService(
    storage as unknown as McStorageService,
    files as unknown as SpotBackgroundFilesService,
  );
  const coverage = { assertUncovered: jest.fn(async () => undefined) };
  const commercials = {
    assertRenderAvailable: jest.fn(async () => undefined),
    appendEvent: jest.fn(async (manager: { events: unknown[] }, event: unknown) => {
      if (hooks.failAt.event) throw hooks.failAt.event;
      manager.events.push(event);
    }),
  };
  const providers = new SpotClipProviderResolver({} as never, {} as never);
  const resolve = jest.spyOn(providers, 'resolve');
  const fakeCommercials = commercials as unknown as CommercialsService;
  const checks = new SpotComposeVideoChecks(
    dataSource,
    fakeCommercials,
    coverage as unknown as SpotCharacterCoverageService,
    providers,
  );
  const writer = new SpotComposeVideoWriter(dataSource, art, fakeCommercials);
  const service = new SpotComposeVideoService(dataSource, world.service, checks, writer);
  return { ...world, rows, hooks, service, storage, files, coverage, commercials, resolve, art };
}

export type VideoWorld = Awaited<ReturnType<typeof videoWorld>>;

/** O pedido certo para o rascunho do mundo: a revisão e o hash dele, e a arte de trás do descritor de teste (9:16, opaca). */
export async function validRequest(
  world: VideoWorld,
  over: Partial<SpotComposeVideoRequest> = {},
): Promise<SpotComposeVideoRequest> {
  return {
    art: await backPlane('9:16'),
    foreground: null,
    expectedRevision: world.row.revision,
    descriptorHash: composeDescriptorHash(world.row.document),
    ...over,
  };
}
