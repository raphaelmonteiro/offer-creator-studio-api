import { randomUUID } from 'crypto';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as sharp from 'sharp';
import { AnimationQueueService, QUEUES } from '../../../shared/queue/animation-queue.service';
import { overrideEnv } from '../../../shared/testing/e2e-app';
import { useE2eHarness } from '../../../shared/testing/e2e-harness';
import { describeIfE2eDb } from '../../../shared/testing/e2e-test-db';
import {
  applySpotComposeSeed,
  SpotComposeSeed,
} from '../../../shared/testing/spot-compose-seed.testutil';
import { OpenAiImageService } from '../../ai/openai-image.service';
import { CommercialsService } from '../commercials.service';
import { McEnabledGuard } from '../mc-enabled.guard';
import { composeBlock } from './domain/spot-compose-descriptor.testutil';
import { SpotBackgroundProcessor } from './processors/spot-background.processor';
import { SPOT_COMPOSE_BACKGROUND_PROVIDERS } from './services/spot-compose-background.providers';
import { SPOT_COMPOSE_PROVIDERS } from './services/spot-compose.providers';
import { SPOT_COSTS_SQL } from './services/spot-admin-costs.service';
import { SpotLedgerService } from './services/spot-ledger.service';
import { SpotComposeBackgroundsController } from './spot-compose-backgrounds.controller';
import { composeApi, SPOT_COMPOSE_BASE, seededDescriptor } from './spot-compose-e2e.testutil';
import { SpotComposeController } from './spot-compose.controller';
import { SpotComposedEnabledGuard } from './spot-composed-enabled.guard';

/** As variáveis da suíte, fixas aqui: o provedor é o mock, com latência curta, e a fila é a real do banco de e2e. */
const FLAGS = {
  MC_ENABLED: 'true',
  MC_FORMATS: 'spot',
  MC_SPOT_COMPOSED_ENABLED: 'true',
  MC_SPOT_BACKGROUND_PROVIDER: 'mock',
  TEMPLATE_SCENE_MOCK_LATENCY_MS: '100',
  TEMPLATE_SCENE_MOCK_SLOW_MS: '4000',
};
const PROMPT = 'Raios de sol verdes, clima de feirão, sem nada escrito';
const READY_TIMEOUT_MS = 30_000;

interface Generation {
  id: string;
  status: string;
  imageUrl: string | null;
  thumbUrl: string | null;
  width: number | null;
  height: number | null;
}

/** O fluxo do fundo por IA sobre o app montado: guards, pipe global, fila real e SQL real (change 58, task 1.15). */
describeIfE2eDb('Compor a peça: fundo por IA (e2e)', () => {
  let restoreFlags: () => void;
  beforeAll(() => {
    restoreFlags = overrideEnv(FLAGS);
  });
  afterAll(() => restoreFlags());

  const h = useE2eHarness({
    jobQueue: true,
    controllers: [SpotComposeController, SpotComposeBackgroundsController],
    providers: [
      ...SPOT_COMPOSE_PROVIDERS,
      ...SPOT_COMPOSE_BACKGROUND_PROVIDERS,
      // O mock não toca na imagem geral da OpenAI; o ledger grava a linha e o evento de auditoria é do módulo inteiro.
      { provide: OpenAiImageService, useValue: {} },
      { provide: CommercialsService, useValue: { appendEvent: async () => undefined } },
      SpotLedgerService,
      AnimationQueueService,
      McEnabledGuard,
      SpotComposedEnabledGuard,
    ],
  });
  let spot: SpotComposeSeed;
  let token: string;
  const draftIds: string[] = [];

  beforeAll(async () => {
    spot = await applySpotComposeSeed(h.dataSource, {
      uploadsDir: h.uploadsDir,
      suffix: `b${Date.now().toString(36)}`,
    });
    h.onCleanup(() => spot.cleanup());
    h.onCleanup(async () => {
      // só o que a suíte criou, pelos ids anotados (L-33): as linhas do ledger saem pelo rascunho do meta
      await h.dataSource.query(
        `DELETE FROM mc_provider_calls WHERE meta->>'draftId' = ANY($1::text[])`,
        [draftIds],
      );
      await h.dataSource.query(`DELETE FROM mc_spot_compose_drafts WHERE id = ANY($1::uuid[])`, [
        draftIds,
      ]);
    });
    token = h.app.jwt.sign({ sub: spot.user.id, email: spot.user.email });
    const processor = h.app.app.get(SpotBackgroundProcessor);
    await h.app.app
      .get(AnimationQueueService)
      .subscribe(QUEUES.MC_SPOT_BACKGROUND, 1, (job: { backgroundId: string }) =>
        processor.process(job),
      );
  });

  const api = composeApi(
    h,
    () => token,
    () => spot,
  );
  const newDraft = async () => {
    const draft = await api.created();
    draftIds.push(draft.id);
    return draft as { id: string; revision: number };
  };
  const ask = (draftId: string, over: Record<string, unknown> = {}) =>
    api.call('post', `/drafts/${draftId}/backgrounds`, {
      requestKey: randomUUID(),
      format: '9:16',
      prompt: PROMPT,
      ...over,
    });
  const list = async (draftId: string) =>
    (await api.call('get', `/drafts/${draftId}/backgrounds`)).body.data;
  /** Consulta a lista, como a tela, até a geração sair de "gerando". */
  async function untilSettled(draftId: string) {
    const deadline = Date.now() + READY_TIMEOUT_MS;
    for (;;) {
      const data = await list(draftId);
      if (!data.generating) return data;
      if (Date.now() > deadline) throw new Error('o fundo não saiu de "gerando" a tempo');
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
  const fileOf = (draftId: string, name: string) =>
    path.join(h.uploadsDir, 'commercials', 'spot-compose', draftId, name);
  const ledgerOf = (draftId: string) =>
    h.dataSource.query(
      `SELECT id, "spotId", kind, result, "providerRequestId" FROM mc_provider_calls WHERE meta->>'draftId' = $1`,
      [draftId],
    );

  /** Quantas linhas as tabelas do Template Pro e dos ativos de animação têm agora. */
  const templateProRows = async (): Promise<number[]> =>
    Promise.all(
      ['template_scenes', 'template_scene_assets', 'animation_assets'].map(async (table) =>
        Number((await h.dataSource.query(`SELECT count(*) AS n FROM ${table}`))[0].n),
      ),
    );

  let first: { draftId: string; generation: Generation; requestKey: string };

  it('sem token: 401 UNAUTHORIZED, nas três rotas', async () => {
    const id = randomUUID();
    const requests = [
      () => h.http().post(`${SPOT_COMPOSE_BASE}/drafts/${id}/backgrounds`).send({}),
      () => h.http().get(`${SPOT_COMPOSE_BASE}/drafts/${id}/backgrounds`),
      () => h.http().get(`${SPOT_COMPOSE_BASE}/clients/${id}/logo-colors`),
    ];
    for (const request of requests) {
      const response = await request();
      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('UNAUTHORIZED');
    }
  });

  it('pede com o mock até ready: 202, fila real, arquivo de 1080 × 1920 em uploads, uma linha no ledger fora dos custos do spot', async () => {
    const draft = await newDraft();
    const requestKey = randomUUID();
    const templateProBefore = await templateProRows();

    const accepted = await ask(draft.id, { requestKey });
    expect(accepted.status).toBe(202);
    expect(accepted.body.data).toMatchObject({
      status: 'generating',
      replayed: false,
      imageUrl: null,
    });

    const settled = await untilSettled(draft.id);
    const [generation] = settled.items as Generation[];
    expect(generation).toMatchObject({
      id: accepted.body.data.id,
      status: 'ready',
      width: 1080,
      height: 1920,
    });
    expect(settled).toMatchObject({
      count: 1,
      readyCount: 1,
      remaining: 3,
      unitUsd: 0.13,
      spentUsd: 0.13,
    });
    const image = await sharp(
      await fs.readFile(fileOf(draft.id, `${generation.id}.png`)),
    ).metadata();
    expect([image.width, image.height, image.format]).toEqual([1080, 1920, 'png']);
    await fs.access(fileOf(draft.id, `${generation.id}-thumb.jpg`));

    const [line, ...others] = await ledgerOf(draft.id);
    expect(others).toEqual([]);
    expect(line).toMatchObject({ spotId: null, kind: 'image', result: 'ok' });
    const costs = await h.dataSource.query(SPOT_COSTS_SQL, [
      new Date(Date.now() - 3_600_000),
      new Date(Date.now() + 3_600_000),
    ]);
    expect(costs.map((row: { providerRequestId: string }) => row.providerRequestId)).not.toContain(
      line.providerRequestId,
    );
    expect(await templateProRows()).toEqual(templateProBefore);
    first = { draftId: draft.id, generation, requestKey };
  });

  it('repetir a chave devolve 200 com a mesma geração, e o ledger continua com uma linha', async () => {
    const again = await ask(first.draftId, { requestKey: first.requestKey });

    expect(again.status).toBe(200);
    expect(again.body.data).toMatchObject({
      id: first.generation.id,
      replayed: true,
      status: 'ready',
    });
    expect((await list(first.draftId)).items).toHaveLength(1);
    expect(await ledgerOf(first.draftId)).toHaveLength(1);
  });

  it('outra chave com a primeira em andamento: 409 BUSY com o id dela; depois de pronta, o pedido passa', async () => {
    const draft = await newDraft();
    const slow = await ask(draft.id, { prompt: `${PROMPT} #lento` });
    expect(slow.status).toBe(202);

    const busy = await ask(draft.id);
    expect(busy.status).toBe(409);
    expect(busy.body.error).toMatchObject({
      code: 'SPOT_COMPOSE_BACKGROUND_BUSY',
      details: { generatingId: slow.body.data.id },
    });
    expect((await untilSettled(draft.id)).items).toHaveLength(1);
    expect((await ask(draft.id)).status).toBe(202);
    await untilSettled(draft.id);
  });

  it('rascunho de outro usuário: 404 SPOT_COMPOSE_DRAFT_NOT_FOUND, sem gravar; campo a mais: 400 do fundo, com details.field (PV-7)', async () => {
    const draft = await newDraft();
    const body = { requestKey: randomUUID(), format: '9:16', prompt: PROMPT };

    const foreign = await h.post(`/commercials/spots/compose/drafts/${draft.id}/backgrounds`, body);
    expect(foreign.status).toBe(404);
    expect(foreign.body.error.code).toBe('SPOT_COMPOSE_DRAFT_NOT_FOUND');

    const extra = await ask(draft.id, { model: 'gpt-image-2' });
    expect(extra.status).toBe(400);
    expect(extra.body.error).toMatchObject({
      code: 'SPOT_COMPOSE_BACKGROUND_REQUEST_INVALID',
      details: { field: 'model' },
    });
    expect((await list(draft.id)).items).toEqual([]);
  });

  it('salvar o descritor: id gerado que não existe é 404 SPOT_COMPOSE_BACKGROUND_NOT_FOUND; o pronto do rascunho salva', async () => {
    const draft = await newDraft();
    const withBackground = (imageId: string) => {
      const document = seededDescriptor(spot);
      const block = composeBlock(document, 'background');
      block.fill = { kind: 'ai', imageId } as never;
      block.ai.generatedIds = [imageId];
      return document;
    };

    const missing = await api.save(draft, { document: withBackground(randomUUID()) });
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('SPOT_COMPOSE_BACKGROUND_NOT_FOUND');

    const generated = await ask(draft.id);
    await untilSettled(draft.id);
    const saved = await api.save(draft, { document: withBackground(generated.body.data.id) });
    expect(saved.status).toBe(200);
    expect(saved.body.data.issues).toEqual([]);
  });

  it('as cores do logo do Mercado Bom Preço da semente: Verde #166534 e Vermelho #D7261E', async () => {
    const response = await api.call('get', `/clients/${spot.clients[0].id}/logo-colors`);

    expect(response.status).toBe(200);
    expect(response.body.data).toEqual({
      clientId: spot.clients[0].id,
      hasLogo: true,
      colors: [
        { name: 'Verde do logo', color: '#166534' },
        { name: 'Vermelho do logo', color: '#D7261E' },
      ],
    });
  });

  it('apagar o rascunho apaga a pasta dos fundos e as gerações saem em cascata', async () => {
    await fs.access(fileOf(first.draftId, `${first.generation.id}.png`));

    const removed = await api.call('delete', `/drafts/${first.draftId}`);

    expect(removed.status).toBe(200);
    await expect(fs.access(path.dirname(fileOf(first.draftId, 'x')))).rejects.toThrow();
    const rows = await h.dataSource.query(
      `SELECT count(*) FROM mc_spot_compose_backgrounds WHERE "draftId" = $1`,
      [first.draftId],
    );
    expect(Number(rows[0].count)).toBe(0);
  });
});
