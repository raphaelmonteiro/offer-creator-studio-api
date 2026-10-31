import { HttpException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AnimationQueueService } from '../../../../shared/queue/animation-queue.service';
import { TaskTransitionService } from '../../../../shared/state/task-transition.service';
import { CommercialsService } from '../../commercials.service';
import { McKitStatus } from '../../domain/mc-state-machines';
import { McCharacterKit } from '../../entities/mc-character-kit.entity';
import { McKitCandidate } from '../../entities/mc-kit-candidate.entity';
import { McKitsService } from '../../services/mc-kits.service';
import { McKitViewService } from '../../services/mc-kit-view.service';
import { McVoicesService } from '../../services/mc-voices.service';
import { McCharacterBibleVersion } from '../entities/mc-character-bible-version.entity';
import { SpotBibleMasterViewService } from './spot-bible-master-view.service';
import { SpotBibleService } from './spot-bible.service';
import { SpotBibleViewService } from './spot-bible-view.service';

type Row = Record<string, unknown>;
const USER = 'u1';
const KIT = '11111111-1111-4111-8111-111111111111';

/** Armazém em memória: o suficiente de `Repository`/`EntityManager` para os comandos da Bíblia. */
class Store {
  rows = new Map<unknown, Row[]>();
  seq = 0;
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

function build(opts: { kitStatus?: McKitStatus; kitOwner?: string } = {}) {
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
  const service = new SpotBibleService(
    dataSource,
    views as unknown as SpotBibleViewService,
    kits as unknown as McKitsService,
    voices as unknown as McVoicesService,
    commercials as unknown as CommercialsService,
    transitions as unknown as TaskTransitionService,
  );
  const master = new SpotBibleMasterViewService(
    dataSource,
    service,
    views as unknown as SpotBibleViewService,
    kitView as unknown as McKitViewService,
    queue as unknown as AnimationQueueService,
  );
  return { service, master, store, kits, voices, queue, views, kitView };
}

const codeOf = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (err: HttpException) => ({ status: err.getStatus(), ...(err.getResponse() as object) }),
  );

/** Leva a v1 até estar completa (figurino, voz, vista mestre) e devolve o rascunho. */
async function completeDraft(ctx: ReturnType<typeof build>) {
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

describe('SpotBibleService', () => {
  it('cria a v1 em rascunho pré-preenchida do kit (201) e repetir devolve a mesma (200)', async () => {
    const { service, store } = build();
    const first = await service.create(USER, KIT);
    expect(first.created).toBe(true);
    expect(store.list(McCharacterBibleVersion)[0]).toMatchObject({
      version: 1,
      status: 'draft',
      kitId: KIT,
    });
    const again = await service.create(USER, KIT);
    expect(again.created).toBe(false);
    expect(store.list(McCharacterBibleVersion)).toHaveLength(1);
  });

  it('kit generating → 422 KIT_NOT_READY; kit de outro usuário → 404 BIBLE_NOT_FOUND', async () => {
    expect(
      await codeOf(build({ kitStatus: McKitStatus.GENERATING }).service.create(USER, KIT)),
    ).toMatchObject({
      status: 422,
      code: 'KIT_NOT_READY',
      details: { kitStatus: 'generating' },
    });
    const other = build({ kitOwner: 'outro' }).service;
    expect(await codeOf(other.create(USER, KIT))).toMatchObject({
      status: 404,
      code: 'BIBLE_NOT_FOUND',
    });
    expect(await codeOf(other.get(USER, KIT))).toMatchObject({
      status: 404,
      code: 'BIBLE_NOT_FOUND',
    });
  });

  it('PATCH com revisão velha → 409 sem gravar; voz fora do catálogo → 422 e a anterior continua', async () => {
    const ctx = build();
    await ctx.service.create(USER, KIT);
    expect(
      await codeOf(ctx.service.patch(USER, KIT, { expectedRevision: 9 } as never)),
    ).toMatchObject({
      status: 409,
      code: 'REVISION_CONFLICT',
      details: { currentRevision: 1 },
    });
    await ctx.service.patch(USER, KIT, { expectedRevision: 1, voiceId: 'marina' } as never);
    expect(
      await codeOf(ctx.service.patch(USER, KIT, { expectedRevision: 2, voiceId: 'fora' } as never)),
    ).toMatchObject({
      status: 422,
      code: 'VOICE_NOT_IN_CATALOG',
    });
    expect(ctx.store.list(McCharacterBibleVersion)[0]).toMatchObject({
      voiceId: 'real-marina',
      revision: 2,
    });
  });

  it('léxico inválido → 422 BIBLE_LEXICON_INVALID e nada é gravado', async () => {
    const ctx = build();
    await ctx.service.create(USER, KIT);
    expect(
      await codeOf(
        ctx.service.patch(USER, KIT, {
          expectedRevision: 1,
          lexicon: [{ term: '', say: 'x' }],
        } as never),
      ),
    ).toMatchObject({ status: 422, code: 'BIBLE_LEXICON_INVALID' });
    expect(ctx.store.list(McCharacterBibleVersion)[0].revision).toBe(1);
  });

  it('aprovar com ficha incompleta → 422 BIBLE_SHEET_INCOMPLETE com details.missing', async () => {
    const ctx = build();
    await ctx.service.create(USER, KIT);
    expect(await codeOf(ctx.service.approve(USER, KIT, { expectedRevision: 1 }))).toMatchObject({
      status: 422,
      code: 'BIBLE_SHEET_INCOMPLETE',
      details: { missing: ['wardrobe', 'voice', 'masterView'] },
    });
  });

  it('aprova a v1: kit em review é aprovado junto com a voz da Bíblia; repetir devolve a aprovada sem mudar nada', async () => {
    const ctx = build();
    const draft = await completeDraft(ctx);
    const out = await ctx.service.approve(USER, KIT, {
      expectedRevision: draft.revision as number,
    });
    expect(out).toMatchObject({ status: 'approved' });
    expect(ctx.kits.approveKit).toHaveBeenCalledWith(
      USER,
      KIT,
      expect.objectContaining({ voiceId: 'real-marina' }),
    );
    expect(draft.approvedAt).toBeInstanceOf(Date);
    const revisionAfter = draft.revision;
    const again = await ctx.service.approve(USER, KIT, { expectedRevision: 1 });
    expect(again).toMatchObject({ status: 'approved' });
    expect(draft.revision).toBe(revisionAfter);
    expect(ctx.kits.approveKit).toHaveBeenCalledTimes(1);
  });

  it('kit já aprovado: aprovar a Bíblia não aprova o kit de novo', async () => {
    const ctx = build({ kitStatus: McKitStatus.APPROVED });
    const draft = await completeDraft(ctx);
    await ctx.service.approve(USER, KIT, { expectedRevision: draft.revision as number });
    expect(ctx.kits.approveKit).not.toHaveBeenCalled();
  });

  it('editar depois de aprovada cria a v2 em rascunho (forked) e a v1 segue aprovada', async () => {
    const ctx = build({ kitStatus: McKitStatus.APPROVED });
    const v1 = await completeDraft(ctx);
    await ctx.service.approve(USER, KIT, { expectedRevision: v1.revision as number });
    const out = (await ctx.service.patch(USER, KIT, {
      expectedRevision: v1.revision as number,
      lexicon: [{ term: 'Piccin', say: 'Pitchín' }],
    } as never)) as Row;
    expect(out).toMatchObject({ forked: true, version: 2, status: 'draft' });
    expect(v1.status).toBe('approved');
    const rows = ctx.store.list(McCharacterBibleVersion);
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({ masterViewAssetId: 'asset-mv', voiceId: 'real-marina' });
    expect(rows[1].lexicon).toEqual([{ term: 'Piccin', say: 'Pitchín' }]);
  });

  it('vista mestre: 3 candidatos (mascote ou logo), job publicado, créditos estimados, sem aceite de direitos', async () => {
    const ctx = build();
    await ctx.service.create(USER, KIT);
    const out = (await ctx.master.startMasterView(USER, KIT, { adjustments: 'sem boné' })) as Row;
    const rows = ctx.store.list(McKitCandidate);
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => r.kind === 'master_view' && r.bibleVersionId === 'id-1')).toBe(true);
    expect(new Set(rows.map((r) => r.prompt)).size).toBe(3);
    expect(out.estimatedCredits).toBe(2);
    expect(ctx.queue.publish).toHaveBeenCalledWith(
      'mc.image',
      expect.objectContaining({ kitId: KIT, bibleMasterView: true, bibleVersionId: 'id-1' }),
      expect.anything(),
    );
    expect(JSON.stringify(out)).not.toMatch(/rights|direitos/i);
  });

  it('vista mestre sem rascunho → 422 BIBLE_VERSION_NOT_DRAFT; rodada em curso → 409', async () => {
    const ctx = build();
    expect(await codeOf(ctx.master.startMasterView(USER, KIT, {}))).toMatchObject({
      status: 422,
      code: 'BIBLE_VERSION_NOT_DRAFT',
    });
    await ctx.service.create(USER, KIT);
    ctx.views.roundView.mockResolvedValue({ status: 'generating' });
    expect(await codeOf(ctx.master.startMasterView(USER, KIT, {}))).toMatchObject({
      status: 409,
      code: 'BIBLE_ROUND_IN_PROGRESS',
    });
  });

  it('escolher: candidato de outra versão → 404; sem imagem → 422; escolher de novo o escolhido é idempotente', async () => {
    const ctx = build();
    await ctx.service.create(USER, KIT);
    await ctx.master.startMasterView(USER, KIT, {});
    const rows = ctx.store.list(McKitCandidate);
    expect(
      await codeOf(ctx.master.chooseMasterView(USER, KIT, 'nao-existe', { expectedRevision: 1 })),
    ).toMatchObject({
      status: 404,
      code: 'BIBLE_CANDIDATE_NOT_FOUND',
    });
    expect(
      await codeOf(
        ctx.master.chooseMasterView(USER, KIT, rows[0].id as string, { expectedRevision: 1 }),
      ),
    ).toMatchObject({
      status: 422,
      code: 'BIBLE_CANDIDATE_NOT_READY',
    });
    rows[1].assetId = 'asset-2';
    await ctx.master.chooseMasterView(USER, KIT, rows[1].id as string, { expectedRevision: 1 });
    const draft = ctx.store.list(McCharacterBibleVersion)[0];
    expect(draft).toMatchObject({ masterViewAssetId: 'asset-2', revision: 2 });
    expect(rows[1].chosen).toBe(true);
    await ctx.master.chooseMasterView(USER, KIT, rows[1].id as string, { expectedRevision: 1 });
    expect(draft.revision).toBe(2);
  });
});
