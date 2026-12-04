import { randomUUID } from 'crypto';
import { overrideEnv } from '../../../shared/testing/e2e-app';
import { useE2eHarness } from '../../../shared/testing/e2e-harness';
import { describeIfE2eDb } from '../../../shared/testing/e2e-test-db';
import {
  applySpotComposeSeed,
  SpotComposeSeed,
} from '../../../shared/testing/spot-compose-seed.testutil';
import { McEnabledGuard } from '../mc-enabled.guard';
import { composeBlock, composeDescriptorFixture } from './domain/spot-compose-descriptor.testutil';
import type { SpotComposeDescriptor } from './domain/spot-compose-descriptor';
import { SPOT_COMPOSE_PROVIDERS } from './services/spot-compose.providers';
import { SpotComposeController } from './spot-compose.controller';
import { SpotComposedEnabledGuard } from './spot-composed-enabled.guard';

const BASE = '/v1/commercials/spots/compose';
const FLAGS = {
  MC_ENABLED: 'true',
  MC_FORMATS: 'spot',
  MC_SPOT_COMPOSED_ENABLED: 'true',
  MC_SPOT_TIER_CEILING_ECONOMICO_USD: '3',
  MC_SPOT_TIER_CEILING_PREMIUM_USD: '7',
};

/** Fluxo base do "Compor a peça" sobre o app montado: guards, pipe global e SQL real (change 56, task 1.14). */
describeIfE2eDb('Compor a peça: rascunhos (e2e)', () => {
  const h = useE2eHarness({
    controllers: [SpotComposeController],
    providers: [...SPOT_COMPOSE_PROVIDERS, McEnabledGuard, SpotComposedEnabledGuard],
  });
  let spot: SpotComposeSeed;
  let token: string;

  beforeAll(async () => {
    const restoreFlags = overrideEnv(FLAGS);
    h.onCleanup(async () => restoreFlags());
    spot = await applySpotComposeSeed(h.dataSource, {
      uploadsDir: h.uploadsDir,
      suffix: `e${Date.now().toString(36)}`,
    });
    h.onCleanup(() => spot.cleanup());
    token = h.app.jwt.sign({ sub: spot.user.id, email: spot.user.email });
  });

  const call = (method: 'get' | 'post' | 'put' | 'delete', path: string, body?: object) =>
    h.http()[method](`${BASE}${path}`).set('Authorization', `Bearer ${token}`).send(body);

  /** O descritor de teste apontando para a semente: as seis primeiras fotos, o cliente com logo e o kit aprovado. */
  const descriptor = (firstPhoto = 0): SpotComposeDescriptor => {
    const document = composeDescriptorFixture();
    composeBlock(document, 'offers').cards.forEach((card, index) => {
      card.galleryImageId = spot.photos[(firstPhoto + index) % spot.photos.length].id;
    });
    document.clientId = spot.clients[0].id;
    const character = composeBlock(document, 'character');
    character.kitId = spot.kits[0].kitId;
    character.bibleVersion = 1;
    return document;
  };
  const created = async (over: Record<string, unknown> = {}) =>
    (await call('post', '/drafts', { creationKey: randomUUID(), document: descriptor(), ...over }))
      .body.data;
  const save = (draft: { id: string; revision: number }, over: Record<string, unknown> = {}) =>
    call('put', `/drafts/${draft.id}`, {
      mutationId: randomUUID(),
      expectedRevision: draft.revision,
      title: 'Ofertas da semana 49',
      tier: 'economico',
      preset: 'apresenta',
      document: descriptor(),
      ...over,
    });

  it('sem token: 401 UNAUTHORIZED; com o modo desligado: 404 SPOT_COMPOSED_DISABLED, sem gravar', async () => {
    const anonymous = await h.http().post(`${BASE}/drafts`).send({ creationKey: randomUUID() });
    expect(anonymous.status).toBe(401);
    expect(anonymous.body.error.code).toBe('UNAUTHORIZED');

    const restore = overrideEnv({ MC_SPOT_COMPOSED_ENABLED: 'false' });
    try {
      const off = await call('post', '/drafts', { creationKey: randomUUID() });
      expect(off.status).toBe(404);
      expect(off.body.error.code).toBe('SPOT_COMPOSED_DISABLED');
    } finally {
      restore();
    }
    const rows = await h.dataSource.query(
      `SELECT count(*) FROM mc_spot_compose_drafts WHERE "userId" = $1`,
      [spot.user.id],
    );
    expect(Number(rows[0].count)).toBe(0);
  });

  it('cria sem corpo além da chave: padrões, peça nova, estimativas vazias e o teto da qualidade', async () => {
    const creationKey = randomUUID();
    const first = await call('post', '/drafts', { creationKey });
    expect(first.status).toBe(201);
    expect(first.body.data).toMatchObject({
      title: 'Peça sem título',
      tier: 'economico',
      preset: 'apresenta',
      revision: 1,
      spotId: null,
      canCreate: false,
      speech: {
        estimatedS: 0,
        minS: expect.any(Number),
        maxS: expect.any(Number),
      },
      video: { estimateUsd: null, durationS: null, takes: null, ceilingUsd: 3 },
    });
    const again = await call('post', '/drafts', { creationKey });
    expect(again.status).toBe(200);
    expect(again.body.data.id).toBe(first.body.data.id);
    const rows = await h.dataSource.query(
      `SELECT count(*) FROM mc_spot_compose_drafts WHERE "creationKey" = $1`,
      [creationKey],
    );
    expect(Number(rows[0].count)).toBe(1);
  });

  it('com o descritor completo: sem pendência e pronto para criar o vídeo', async () => {
    const draft = await created();
    expect(draft.issues).toEqual([]);
    expect(draft.canCreate).toBe(true);
    expect(draft.document.blocks.map((block: { type: string }) => block.type)).toEqual(
      composeDescriptorFixture().blocks.map((block) => block.type),
    );
  });

  it('salva e reabre: formato, qualidade e gesto voltam; o resto do descritor não muda', async () => {
    const draft = await created();
    const next = descriptor();
    next.format = '4:5';
    const footer = composeBlock(next, 'footer');
    footer.elements.forEach((element) => {
      if (element.kind === 'address') element.text = 'Rua Nova, 45 · Centro';
    });
    const saved = await save(draft, { tier: 'premium', preset: 'aponta', document: next });
    expect(saved.status).toBe(200);
    expect(saved.body.data).toMatchObject({ revision: 2, replayed: false });

    const reopened = (await call('get', `/drafts/${draft.id}`)).body.data;
    expect(reopened).toMatchObject({ tier: 'premium', preset: 'aponta', revision: 2 });
    expect(reopened.document.format).toBe('4:5');
    expect(composeBlock(reopened.document, 'footer')).toEqual(footer);
    expect(composeBlock(reopened.document, 'offers')).toEqual(
      composeBlock(draft.document, 'offers'),
    );
    expect(composeBlock(reopened.document, 'character')).toEqual(
      composeBlock(draft.document, 'character'),
    );
    // a qualidade Premium não está liberada neste ambiente: o valor fica guardado e vira pendência
    expect(reopened.issues.map((issue: { code: string }) => issue.code)).toContain(
      'SPOT_COMPOSE_TIER_UNAVAILABLE',
    );
    expect(reopened.canCreate).toBe(false);

    const listed = (await call('get', '/drafts?limit=50')).body.data.items.find(
      (item: { id: string }) => item.id === draft.id,
    );
    expect(listed).toMatchObject({ format: '4:5', title: 'Ofertas da semana 49' });
  });

  it('o mesmo mutationId devolve o mesmo rascunho com replayed; duas abas: a segunda recebe 409', async () => {
    const draft = await created();
    const mutationId = randomUUID();
    const first = await save(draft, { mutationId, title: 'Primeira aba' });
    const replay = await save(draft, { mutationId, title: 'Primeira aba' });
    expect(replay.status).toBe(200);
    expect(replay.body.data).toMatchObject({ revision: 2, replayed: true, title: 'Primeira aba' });
    expect(replay.body.data.savedAt).toBe(first.body.data.savedAt);

    const stale = await save(draft, { title: 'Segunda aba' });
    expect(stale.status).toBe(409);
    expect(stale.body.error).toMatchObject({
      code: 'REVISION_CONFLICT',
      details: { currentRevision: 2 },
    });
    const kept = (await call('get', `/drafts/${draft.id}`)).body.data;
    expect(kept).toMatchObject({ title: 'Primeira aba', revision: 2 });
  });

  it('rascunho de outro usuário: 404 SPOT_COMPOSE_DRAFT_NOT_FOUND; campo fora do contrato: 400 do pipe', async () => {
    const draft = await created();
    const foreign = await h.get(`/commercials/spots/compose/drafts/${draft.id}`);
    expect(foreign.status).toBe(404);
    expect(foreign.body.error.code).toBe('SPOT_COMPOSE_DRAFT_NOT_FOUND');

    const extra = await call('post', '/drafts', { creationKey: randomUUID(), foo: 1 });
    expect(extra.status).toBe(400);
    expect(extra.body.error.code).toBe('BAD_REQUEST');
  });

  it('foto apagada da galeria: a leitura mostra a pendência do card e bloqueia; apagar o rascunho vira 404', async () => {
    const gone = spot.photos[11];
    const draft = await created({ document: descriptor(11) });
    expect(draft.canCreate).toBe(true);
    await h.dataSource.query(`DELETE FROM gallery_images WHERE id = $1`, [gone.id]);

    const reopened = (await call('get', `/drafts/${draft.id}`)).body.data;
    const cards = composeBlock(reopened.document, 'offers').cards;
    expect(reopened.issues).toEqual([
      expect.objectContaining({
        code: 'SPOT_COMPOSE_IMAGE_GONE',
        blockId: composeBlock(reopened.document, 'offers').id,
        elementId: cards[0].id,
      }),
    ]);
    expect(reopened.canCreate).toBe(false);

    const removed = await call('delete', `/drafts/${draft.id}`);
    expect(removed.status).toBe(200);
    expect(removed.body.data).toEqual({ id: draft.id });
    expect((await call('get', `/drafts/${draft.id}`)).status).toBe(404);
  });
});
