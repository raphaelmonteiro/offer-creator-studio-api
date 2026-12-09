import * as sharp from 'sharp';
import * as path from 'path';
import {
  SceneGenerateInput,
  SceneImageProvider,
  SceneProviderError,
} from '../../../template-scenes/providers/scene-image-provider';
import { BACKGROUND_PROMPT_RULES } from '../domain/spot-background-prompt';
import { processorWorld, ProcessorWorld } from './spot-background.testutil';

const PROMPT = 'Raios de sol verdes, clima de feirão, sem nada escrito';

/** Um provedor que cobra: devolve a imagem do mock com o custo e o nome dados, ou falha com o erro dado. */
function paidProvider(
  real: SceneImageProvider,
  over: { costUsd?: number | null; fail?: Error },
): SceneImageProvider {
  return {
    name: 'openai',
    edit: real.edit.bind(real),
    generate: jest.fn(async (input: SceneGenerateInput) => {
      if (over.fail) throw over.fail;
      return { ...(await real.generate(input)), costUsd: over.costUsd ?? null };
    }),
  };
}

describe('SpotBackgroundProcessor (provedor mock)', () => {
  let world: ProcessorWorld;
  beforeEach(async () => {
    world = await processorWorld();
  });
  afterEach(() => world.cleanup());

  it('fundo pronto no mock 9:16: arquivo 1080 × 1920, miniatura de 240 px em JPEG, uma linha ok no ledger com custo 0', async () => {
    const row = world.seed({ prompt: PROMPT, format: '9:16' });

    await world.processor.process({ backgroundId: row.id });

    expect(world.rows[0]).toMatchObject({
      status: 'ready',
      width: 1080,
      height: 1920,
      provider: 'mock',
      estimatedUsd: 0,
      actualUsd: 0,
      failureCode: null,
      imageUrl: `/uploads/commercials/spot-compose/${row.draftId}/${row.id}.png`,
      thumbUrl: `/uploads/commercials/spot-compose/${row.draftId}/${row.id}-thumb.jpg`,
    });
    expect(world.rows[0].paidCallStartedAt).toBeInstanceOf(Date);
    expect(world.rows[0].finishedAt).toBeInstanceOf(Date);
    const dir = path.join(world.uploadsDir, 'commercials', 'spot-compose', row.draftId);
    expect(await sharp(path.join(dir, `${row.id}.png`)).metadata()).toMatchObject({
      format: 'png',
      width: 1080,
      height: 1920,
    });
    expect(await sharp(path.join(dir, `${row.id}-thumb.jpg`)).metadata()).toMatchObject({
      format: 'jpeg',
      width: 240,
    });
    expect(world.ledger).toHaveLength(1);
    expect(world.ledger[0]).toMatchObject({
      id: world.rows[0].ledgerCallId,
      input: {
        userId: row.userId,
        kind: 'image',
        provider: 'openai',
        estimatedUsd: 0,
        meta: { draftId: row.draftId, backgroundId: row.id, provider: 'mock' },
        links: { executionId: row.id },
      },
      settle: { result: 'ok', actualUsd: 0, costSource: 'estimated_rate' },
    });
  });

  it('4:5 sai em 1080 × 1350', async () => {
    const row = world.seed({ format: '4:5' });

    await world.processor.process({ backgroundId: row.id });

    expect(world.rows[0]).toMatchObject({ status: 'ready', width: 1080, height: 1350 });
  });

  it('gerar outro mantém o anterior: a primeira geração segue pronta com o mesmo id, arquivo e miniatura, e a pasta do rascunho tem os quatro arquivos', async () => {
    const first = world.seed({ prompt: PROMPT });
    await world.processor.process({ backgroundId: first.id });
    const firstReady = { ...world.rows[0] };
    const second = world.seed({ prompt: PROMPT, draftId: first.draftId });

    await world.processor.process({ backgroundId: second.id });

    expect(world.rows[0]).toEqual(firstReady);
    expect(world.rows[0]).toMatchObject({
      id: first.id,
      status: 'ready',
      imageUrl: `/uploads/commercials/spot-compose/${first.draftId}/${first.id}.png`,
      thumbUrl: `/uploads/commercials/spot-compose/${first.draftId}/${first.id}-thumb.jpg`,
    });
    expect(world.rows[1]).toMatchObject({ id: second.id, status: 'ready' });
    expect(world.rows[1].imageUrl).not.toBe(world.rows[0].imageUrl);
    expect((await world.filesOf(first.draftId)).sort()).toEqual(
      [
        `${first.id}.png`,
        `${first.id}-thumb.jpg`,
        `${second.id}.png`,
        `${second.id}-thumb.jpg`,
      ].sort(),
    );
  });

  it('pede ao provedor o tamanho de pedido, o modelo e a qualidade padrão, com a descrição e a linha de regras no prompt', async () => {
    const row = world.seed({ prompt: PROMPT, format: '9:16' });
    const four = world.seed({ prompt: PROMPT, format: '4:5' });

    await world.processor.process({ backgroundId: row.id });
    await world.processor.process({ backgroundId: four.id });

    const calls = (world.provider.generate as jest.Mock).mock.calls.map(([input]) => input);
    expect(calls).toEqual([
      expect.objectContaining({
        model: 'gpt-image-2.6-sunburst',
        quality: 'high',
        size: '1088x1936',
        correlationId: row.id,
      }),
      expect.objectContaining({ size: '1088x1360', correlationId: four.id }),
    ]);
    expect(calls[0].prompt).toContain(PROMPT);
    expect(calls[0].prompt).toContain(BACKGROUND_PROMPT_RULES);
  });

  it.each([
    ['#falha-quota', 'PROVIDER_QUOTA', 'failed'],
    ['#falha-conteudo', 'PROVIDER_CONTENT_POLICY', 'failed'],
    ['#falha-timeout', 'PROVIDER_TIMEOUT', 'timed_out'],
  ])(
    '%s: a geração fica failed com %s, sem arquivo, e o ledger fecha %s com custo 0',
    async (marker, code, result) => {
      const row = world.seed({ prompt: `Fundo azul ${marker}` });

      await world.processor.process({ backgroundId: row.id });

      expect(world.rows[0]).toMatchObject({
        status: 'failed',
        failureCode: code,
        imageUrl: null,
        thumbUrl: null,
        actualUsd: 0,
      });
      expect(await world.filesOf(row.draftId)).toEqual([]);
      expect(world.ledger).toHaveLength(1);
      expect(world.ledger[0].settle).toMatchObject({ result, failureCode: code, actualUsd: 0 });
    },
  );
});

describe('SpotBackgroundProcessor (custo e falhas do provedor real)', () => {
  let world: ProcessorWorld;
  afterEach(() => world.cleanup());

  it('custo informado pelo provedor vai ao ledger e à linha; estimado pela variável (0,13)', async () => {
    world = await processorWorld({ wrap: (mock) => paidProvider(mock, { costUsd: 0.07 }) });
    const row = world.seed();

    await world.processor.process({ backgroundId: row.id });

    expect(world.rows[0]).toMatchObject({
      status: 'ready',
      estimatedUsd: 0.13,
      actualUsd: 0.07,
      provider: 'openai',
    });
    expect(world.ledger[0].input).toMatchObject({ estimatedUsd: 0.13 });
    expect(world.ledger[0].settle).toMatchObject({
      result: 'ok',
      actualUsd: 0.07,
      costSource: 'estimated_rate',
    });
  });

  it('custo desconhecido na resposta fecha com o estimado', async () => {
    world = await processorWorld({ wrap: (mock) => paidProvider(mock, { costUsd: null }) });
    const row = world.seed();

    await world.processor.process({ backgroundId: row.id });

    expect(world.ledger[0].settle).toMatchObject({ result: 'ok', actualUsd: 0.13 });
  });

  it('falha com costUsd null (a requisição pode ter sido cobrada) fecha o ledger com o estimado e estimated_rate', async () => {
    const failing = new SceneProviderError('PROVIDER_TIMEOUT', 'tempo', null);
    world = await processorWorld({ wrap: (mock) => paidProvider(mock, { fail: failing }) });
    const row = world.seed();

    await world.processor.process({ backgroundId: row.id });

    expect(world.rows[0]).toMatchObject({
      status: 'failed',
      failureCode: 'PROVIDER_TIMEOUT',
      actualUsd: 0.13,
    });
    expect(world.ledger[0].settle).toEqual({
      result: 'timed_out',
      failureCode: 'PROVIDER_TIMEOUT',
      actualUsd: 0.13,
      costSource: 'estimated_rate',
    });
  });

  it('falha com custo conhecido (recusa antes da rede, 0) fecha com esse custo', async () => {
    const failing = new SceneProviderError('PROVIDER_QUOTA', 'sem saldo', 0);
    world = await processorWorld({ wrap: (mock) => paidProvider(mock, { fail: failing }) });
    const row = world.seed();

    await world.processor.process({ backgroundId: row.id });

    expect(world.rows[0]).toMatchObject({ failureCode: 'PROVIDER_QUOTA', actualUsd: 0 });
    expect(world.ledger[0].settle).toMatchObject({ result: 'failed', actualUsd: 0 });
  });

  it('erro que não é do provedor vira PROVIDER_ERROR, cobrado pelo estimado', async () => {
    world = await processorWorld({
      wrap: (mock) => paidProvider(mock, { fail: new Error('boom') }),
    });
    const row = world.seed();

    await world.processor.process({ backgroundId: row.id });

    expect(world.rows[0]).toMatchObject({
      status: 'failed',
      failureCode: 'PROVIDER_ERROR',
      actualUsd: 0.13,
    });
    expect(world.ledger[0].settle).toMatchObject({
      result: 'failed',
      failureCode: 'PROVIDER_ERROR',
    });
  });
});

describe('SpotBackgroundProcessor: ajuste de um fundo gerado', () => {
  let world: ProcessorWorld;
  beforeEach(async () => {
    world = await processorWorld();
  });
  afterEach(() => world.cleanup());

  it('edita a imagem do fundo de origem, no tamanho do pedido, sem gerar uma nova', async () => {
    const parent = world.seed({ format: '9:16' });
    await world.processor.process({ backgroundId: parent.id });
    const child = world.seed({
      draftId: parent.draftId,
      parentId: parent.id,
      prompt: 'Deixe mais escuro',
    });
    const edit = jest.spyOn(world.provider, 'edit');
    jest.mocked(world.provider.generate).mockClear();

    await world.processor.process({ backgroundId: child.id });

    expect(world.provider.generate).not.toHaveBeenCalled();
    const [input] = edit.mock.calls[0];
    expect(input.prompt).toContain('Mudança: Deixe mais escuro');
    expect(await sharp(input.image).metadata()).toMatchObject({ width: 1088, height: 1936 });
    expect(world.rows[1]).toMatchObject({ status: 'ready', width: 1080, height: 1920 });
  });

  it('sem o arquivo de origem a geração falha antes de qualquer gasto', async () => {
    const parent = world.seed({ status: 'ready', imageUrl: '/uploads/nao-existe.png' });
    const child = world.seed({ draftId: parent.draftId, parentId: parent.id });

    await world.processor.process({ backgroundId: child.id });

    expect(world.rows[1]).toMatchObject({ status: 'failed', failureCode: 'PROVIDER_ERROR' });
    expect(world.ledger).toHaveLength(0);
  });
});
