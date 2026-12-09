import { HttpException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AnimationQueueService } from '../../../../shared/queue/animation-queue.service';
import { TaskTransitionService } from '../../../../shared/state/task-transition.service';
import { CommercialsService } from '../../commercials.service';
import { McKitStatus } from '../../domain/mc-state-machines';
import { McCharacterKit } from '../../entities/mc-character-kit.entity';
import { McKitCandidate } from '../../entities/mc-kit-candidate.entity';
import { McKitCandidatesService } from '../../services/mc-kit-candidates.service';
import { McKitsService } from '../../services/mc-kits.service';
import { McKitViewService } from '../../services/mc-kit-view.service';
import { McVoicesService } from '../../services/mc-voices.service';
import { McCharacterBibleVersion } from '../entities/mc-character-bible-version.entity';
import { SpotBibleMasterViewService } from './spot-bible-master-view.service';
import { SpotBibleService } from './spot-bible.service';
import { SpotBibleWardrobeService } from './spot-bible-wardrobe.service';
import { SpotBibleViewService } from './spot-bible-view.service';

export type Row = Record<string, unknown>;
export const USER = 'u1';
export const KIT = '11111111-1111-4111-8111-111111111111';

/** Armazém em memória: o suficiente de `Repository`/`EntityManager` para os comandos da Bíblia. */
class Store {
  rows = new Map<unknown, Row[]>();
  seq = 0;
  /** Gancho de teste: roda no próximo `save` (simula a requisição concorrente que gravou antes). */
  beforeSave: (() => void) | null = null;
  list(entity: unknown): Row[] {
    if (!this.rows.has(entity)) this.rows.set(entity, []);
    return this.rows.get(entity) as Row[];
  }
  match(row: Row, where: Row): boolean {
    return Object.entries(where).every(([k, v]) => row[k] === v);
  }
  repo(entity: unknown) {
    const list = this.list(entity);
    return {
      create: (row: Row) => ({ ...row }),
      save: async (input: Row | Row[]) => {
        const hook = this.beforeSave;
        this.beforeSave = null;
        hook?.();
        const items = Array.isArray(input) ? input : [input];
        const saved = items.map((item) => {
          const row = {
            id: `id-${++this.seq}`,
            revision: 1,
            createdAt: new Date(),
            updatedAt: new Date(),
            approvedAt: null,
            masterViewAssetId: null,
            masterViewRoundId: null,
            assetId: null,
            chosen: false,
            ...item,
          };
          list.push(row);
          return row;
        });
        return Array.isArray(input) ? saved : saved[0];
      },
      find: async ({ where, order }: { where: Row; order?: Row }) => {
        const found = list.filter((r) => this.match(r, where));
        if (order?.version === 'DESC')
          found.sort((a, b) => (b.version as number) - (a.version as number));
        return found;
      },
      findOneBy: async (where: Row) => list.find((r) => this.match(r, where)) ?? null,
      findOneByOrFail: async (where: Row) => list.find((r) => this.match(r, where)) as Row,
      update: async (where: Row, patch: Row) => {
        const hit = list.filter((r) => this.match(r, where));
        hit.forEach((r) => Object.assign(r, patch));
        return { affected: hit.length };
      },
    };
  }
}

export function build(opts: { kitStatus?: McKitStatus; kitOwner?: string } = {}) {
  const store = new Store();
  const kit = {
    id: KIT,
    userId: opts.kitOwner ?? USER,
    source: 'mascot',
    style: '3d',
    status: opts.kitStatus ?? McKitStatus.REVIEW,
    canonicalDesc: JSON.stringify({ traits: ['chef'], colors: [], style: '3D', doNots: [] }),
    voiceId: null,
    voiceDelivery: null,
  };
  store.list(McCharacterKit).push(kit);
  const manager = {
    create: (_e: unknown, row: Row) => ({ ...row }),
    save: async (rows: Row[]) => store.repo(McKitCandidate).save(rows),
    update: (entity: unknown, where: Row, patch: Row) => store.repo(entity).update(where, patch),
  };
  const dataSource = {
    getRepository: (e: unknown) => store.repo(e),
    transaction: (fn: (m: unknown) => unknown) => fn(manager),
    query: jest.fn().mockResolvedValue([]),
  } as unknown as DataSource;
  const views = {
    versionView: jest.fn(async (v: Row, extra?: Row) => ({ ...v, ...extra })),
    bibleView: jest.fn(),
    roundView: jest.fn().mockResolvedValue(null),
  };
  const kitView = { resolveIdentityAsset: jest.fn().mockResolvedValue({ id: 'id-asset' }) };
  const kits = { approveKit: jest.fn().mockResolvedValue(undefined) };
  const voices = {
    resolveProviderVoiceId: jest.fn(async (_u: string, id: string) => {
      if (id === 'fora') {
        throw new HttpException({ code: 'VOICE_NOT_IN_CATALOG', message: 'x' }, 422);
      }
      return `real-${id}`;
    }),
  };
  const commercials = { appendEvent: jest.fn() };
  const transitions = { notify: jest.fn() };
  const queue = { publish: jest.fn() };
  const wardrobes = { suggest: jest.fn().mockResolvedValue([]) };
  const candidates = { translateAdjustments: jest.fn(async (text: string) => `en:${text}`) };
  const service = new SpotBibleService(
    dataSource,
    views as unknown as SpotBibleViewService,
    kits as unknown as McKitsService,
    voices as unknown as McVoicesService,
    commercials as unknown as CommercialsService,
    transitions as unknown as TaskTransitionService,
    candidates as unknown as McKitCandidatesService,
    wardrobes as unknown as SpotBibleWardrobeService,
  );
  const master = new SpotBibleMasterViewService(
    dataSource,
    service,
    views as unknown as SpotBibleViewService,
    kitView as unknown as McKitViewService,
    queue as unknown as AnimationQueueService,
  );
  return { service, master, store, kits, voices, queue, views, kitView, candidates, wardrobes };
}

export const codeOf = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (err: HttpException) => ({ status: err.getStatus(), ...(err.getResponse() as object) }),
  );

/** Leva a v1 até estar completa (figurino, voz, vista mestre) e devolve o rascunho. */
export async function completeDraft(ctx: ReturnType<typeof build>) {
  await ctx.service.create(USER, KIT);
  const draft = ctx.store.list(McCharacterBibleVersion)[0];
  await ctx.service.patch(USER, KIT, {
    expectedRevision: 1,
    sheet: { wardrobe: [{ en: 'red apron' }] },
    voiceId: 'marina',
  } as never);
  Object.assign(draft, { masterViewAssetId: 'asset-mv' });
  return draft;
}
