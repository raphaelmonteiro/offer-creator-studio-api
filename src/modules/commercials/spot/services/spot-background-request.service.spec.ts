import { randomUUID } from 'crypto';
import { AnimationQueueService } from '../../../../shared/queue/animation-queue.service';
import { SPOT_BACKGROUND_EXPIRE_MS } from '../domain/spot-background-status';
import type { SpotBackgroundRequest } from '../domain/spot-background-request';
import { httpFailure } from './spot-compose-draft.testutil';
import { SpotBackgroundRequestService } from './spot-background-request.service';
import { backgroundRow, backgroundWorld } from './spot-background.testutil';
import { OTHER_USER, USER } from './spot-compose-draft.testutil';

const PROMPT = 'Raios de sol verdes, clima de feirão, sem nada escrito';

const setup = (draft = {}) => {
  const world = backgroundWorld(draft);
  const service = new SpotBackgroundRequestService(
    world.dataSource,
    world.queue as unknown as AnimationQueueService,
  );
  const ask = (over: Partial<SpotBackgroundRequest> = {}, user = USER, now?: Date) =>
    service.request(
      { userId: user, draftId: world.draftId },
      { requestKey: randomUUID(), format: '9:16', prompt: PROMPT, ...over },
      world.config,
      now,
    );
  const seed = (...statuses: Array<'generating' | 'ready' | 'failed'>) =>
    statuses.forEach((status) =>
      world.backgrounds.push(backgroundRow({ draftId: world.draftId, status })),
    );
  return { world, ask, seed };
};

describe('SpotBackgroundRequestService.request', () => {
  it('pedido aceito: grava a geração generating e publica o job na mesma transação, sem retentativa', async () => {
    const { world, ask } = setup();
    const key = randomUUID();

    const { background, replayed } = await ask({ requestKey: key, format: '4:5' });

    expect(replayed).toBe(false);
    expect(background).toMatchObject({
      userId: USER,
      draftId: world.draftId,
      requestKey: key,
      format: '4:5',
      prompt: PROMPT,
      status: 'generating',
    });
    expect(world.events).toEqual(['lock', 'insert', 'publish', 'commit']);
    expect(world.published).toEqual([
      {
        queue: 'mc.spot_background',
        data: { backgroundId: background.id },
        options: { manager: expect.anything(), retryLimit: 0, expireInSeconds: 300 },
      },
    ]);
  });

  it('a mesma requestKey devolve a geração já criada, sem gravar nem publicar de novo, mesmo com o rascunho convertido', async () => {
    const { world, ask } = setup();
    const key = randomUUID();
    const first = await ask({ requestKey: key });
    world.drafts[0].spotId = randomUUID();

    const second = await ask({ requestKey: key, prompt: 'outro texto' });

    expect(second.replayed).toBe(true);
    expect(second.background.id).toBe(first.background.id);
    expect(world.backgrounds).toHaveLength(1);
    expect(world.queue.publish).toHaveBeenCalledTimes(1);
  });

  it('duplo clique em paralelo: um 202 e um replay com o mesmo id, uma linha e um job', async () => {
    const { world, ask } = setup();
    const key = randomUUID();

    const [a, b] = await Promise.all([ask({ requestKey: key }), ask({ requestKey: key })]);

    expect([a.replayed, b.replayed].sort()).toEqual([false, true]);
    expect(a.background.id).toBe(b.background.id);
    expect(world.backgrounds).toHaveLength(1);
    expect(world.queue.publish).toHaveBeenCalledTimes(1);
  });

  it('duas abas com chaves diferentes: uma cria e a outra recebe 409 BUSY com o id da primeira', async () => {
    const { world, ask } = setup();

    const results = await Promise.allSettled([ask(), ask()]);

    const rejected = results.filter((result) => result.status === 'rejected');
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(
      await httpFailure(Promise.reject((rejected[0] as PromiseRejectedResult).reason)),
    ).toEqual({
      status: 409,
      body: {
        code: 'SPOT_COMPOSE_BACKGROUND_BUSY',
        message: 'Um fundo ainda está sendo gerado. Espere ele ficar pronto.',
        details: { generatingId: world.backgrounds[0].id },
      },
    });
    expect(world.backgrounds).toHaveLength(1);
    expect(world.queue.publish).toHaveBeenCalledTimes(1);
  });

  it('rascunho de outro usuário ou inexistente é 404 e nada é criado', async () => {
    const { world, ask } = setup();

    const foreign = await httpFailure(ask({}, OTHER_USER));

    expect(foreign).toEqual({
      status: 404,
      body: { code: 'SPOT_COMPOSE_DRAFT_NOT_FOUND', message: 'Rascunho não encontrado' },
    });
    expect(world.backgrounds).toEqual([]);
    expect(world.queue.publish).not.toHaveBeenCalled();
  });

  it('rascunho que virou vídeo é 422 SPOT_COMPOSE_DRAFT_CONVERTED', async () => {
    const spotId = randomUUID();
    const { world, ask } = setup({ spotId });

    const failure = await httpFailure(ask());

    expect(failure).toMatchObject({
      status: 422,
      body: { code: 'SPOT_COMPOSE_DRAFT_CONVERTED', details: { spotId } },
    });
    expect(world.backgrounds).toEqual([]);
  });

  it.each([
    ['preço', 'fundo azul escrito OFERTA R$ 9,90', 'price', 'R$ 9,90'],
    ['logo', 'fundo com o logo do mercado', 'logo', 'logo'],
    ['pessoa', 'uma família sorrindo', 'person', 'família'],
  ])(
    'descrição que pede %s é 422 PROMPT_REFUSED, sem linha nem job',
    async (_name, prompt, category, match) => {
      const { world, ask } = setup();

      const failure = await httpFailure(ask({ prompt }));

      expect(failure).toMatchObject({
        status: 422,
        body: { code: 'SPOT_COMPOSE_BACKGROUND_PROMPT_REFUSED', details: { category, match } },
      });
      expect(world.backgrounds).toEqual([]);
      expect(world.queue.publish).not.toHaveBeenCalled();
    },
  );

  it('a recusa da descrição vem antes do 409 e do limite, e depois do convertido', async () => {
    const busy = setup();
    busy.seed('generating');
    expect(await httpFailure(busy.ask({ prompt: 'fundo com preço R$ 5' }))).toMatchObject({
      status: 422,
      body: { code: 'SPOT_COMPOSE_BACKGROUND_PROMPT_REFUSED' },
    });
    const converted = setup({ spotId: randomUUID() });
    expect(await httpFailure(converted.ask({ prompt: 'fundo com preço R$ 5' }))).toMatchObject({
      body: { code: 'SPOT_COMPOSE_DRAFT_CONVERTED' },
    });
  });

  it('geração presa há mais de 5 min expira (JOB_EXPIRED) e o pedido novo passa; há menos de 5 min ainda é 409', async () => {
    const { world, ask, seed } = setup();
    const now = new Date('2026-12-04T12:00:00Z');
    seed('generating');
    world.backgrounds[0].createdAt = new Date(now.getTime() - SPOT_BACKGROUND_EXPIRE_MS + 1000);
    expect(await httpFailure(ask({}, USER, now))).toMatchObject({ status: 409 });

    world.backgrounds[0].createdAt = new Date(now.getTime() - SPOT_BACKGROUND_EXPIRE_MS - 1000);
    const { background } = await ask({}, USER, now);

    expect(world.backgrounds[0]).toMatchObject({
      status: 'failed',
      failureCode: 'JOB_EXPIRED',
      finishedAt: now,
    });
    expect(background.status).toBe('generating');
    expect(world.backgrounds).toHaveLength(2);
  });

  it('4 prontas é 422 LIMIT_REACHED com { max, count } e a mensagem com o máximo; ids do descritor não entram na conta', async () => {
    const { world, ask, seed } = setup({
      document: { blocks: [{ type: 'background', ai: { generatedIds: [] } }] },
    });
    seed('ready', 'ready', 'ready', 'ready');

    const failure = await httpFailure(ask());

    expect(failure).toEqual({
      status: 422,
      body: {
        code: 'SPOT_COMPOSE_BACKGROUND_LIMIT_REACHED',
        message:
          'Esta peça já usou as 4 imagens por IA. Escolha um dos fundos gerados, ou use cor ou degradê, que não têm custo.',
        details: { max: 4, count: 4 },
      },
    });
    expect(world.queue.publish).not.toHaveBeenCalled();
  });

  it('Limite configurado: com 2 e 2 prontas, details { max: 2, count: 2 } e a mensagem com "as 2 imagens"', async () => {
    const { world, ask, seed } = setup();
    world.config.aiBackgroundsMax = 2;
    seed('ready', 'ready');

    expect(await httpFailure(ask())).toMatchObject({
      status: 422,
      body: {
        code: 'SPOT_COMPOSE_BACKGROUND_LIMIT_REACHED',
        message:
          'Esta peça já usou as 2 imagens por IA. Escolha um dos fundos gerados, ou use cor ou degradê, que não têm custo.',
        details: { max: 2, count: 2 },
      },
    });
  });

  it('Limite de uma imagem: com o máximo em 1 e 1 pronta, a mensagem diz "1 imagem" e details { max: 1, count: 1 }', async () => {
    const { world, ask, seed } = setup();
    world.config.aiBackgroundsMax = 1;
    seed('ready');

    expect(await httpFailure(ask())).toEqual({
      status: 422,
      body: {
        code: 'SPOT_COMPOSE_BACKGROUND_LIMIT_REACHED',
        message:
          'Esta peça já usou 1 imagem por IA. Escolha um dos fundos gerados, ou use cor ou degradê, que não têm custo.',
        details: { max: 1, count: 1 },
      },
    });
    expect(world.queue.publish).not.toHaveBeenCalled();
  });

  it('Real sem valor não é preço: a descrição com "real" solto passa e a geração é criada', async () => {
    const { world, ask } = setup();

    const { background } = await ask({ prompt: 'Mesa de madeira real, luz de fim de tarde' });

    expect(background.status).toBe('generating');
    expect(world.backgrounds).toHaveLength(1);
    expect(world.published).toHaveLength(1);
  });

  it('Valor com número continua preço: "10 reais" é 422 PROMPT_REFUSED com o valor inteiro em match, sem gravar', async () => {
    const { world, ask } = setup();

    expect(
      await httpFailure(ask({ prompt: 'bancada de feira com 10 reais na placa' })),
    ).toMatchObject({
      status: 422,
      body: {
        code: 'SPOT_COMPOSE_BACKGROUND_PROMPT_REFUSED',
        details: { category: 'price', match: '10 reais' },
      },
    });
    expect(world.backgrounds).toEqual([]);
    expect(world.queue.publish).not.toHaveBeenCalled();
  });

  it('falha não conta: 3 prontas e 2 falhas aceitam o pedido', async () => {
    const { world, ask, seed } = setup();
    seed('ready', 'ready', 'ready', 'failed', 'failed');

    const { background } = await ask();

    expect(background.status).toBe('generating');
    expect(world.backgrounds).toHaveLength(6);
  });

  it('8 tentativas é 422 ATTEMPTS_LIMIT, com o teto de tentativas em details.max', async () => {
    const { world, ask, seed } = setup();
    seed('ready', 'ready', 'failed', 'failed', 'failed', 'failed', 'failed', 'failed');

    const failure = await httpFailure(ask());

    expect(failure).toEqual({
      status: 422,
      body: {
        code: 'SPOT_COMPOSE_BACKGROUND_ATTEMPTS_LIMIT',
        message:
          'O gerador de fundos falhou muitas vezes nesta peça. Use cor ou degradê, que não têm custo.',
        details: { max: 8, attempts: 8 },
      },
    });
    expect(world.queue.publish).not.toHaveBeenCalled();
  });

  it('com a fila fora do ar a geração fica generating (expira em 5 min); outro erro da fila desfaz o pedido', async () => {
    const down = setup();
    down.world.publishFails.message = 'Fila não inicializada';
    const { background } = await down.ask();
    expect(background.status).toBe('generating');
    expect(down.world.backgrounds).toHaveLength(1);

    const broken = setup();
    broken.world.publishFails.message = 'conexão perdida';
    await expect(broken.ask()).rejects.toThrow('conexão perdida');
    expect(broken.world.backgrounds).toEqual([]);
    expect(broken.world.events).toContain('rollback');
  });
});

describe('SpotBackgroundRequestService.request: ajuste de um fundo gerado', () => {
  /** Um fundo pronto 9:16 desta peça, já na tabela. */
  const seedReady = (world: ReturnType<typeof setup>['world']) => {
    const parent = backgroundRow({ draftId: world.draftId, status: 'ready' });
    world.backgrounds.push(parent);
    return parent;
  };

  it('grava o fundo de origem e aceita um pedido que a recusa barraria num fundo do zero', async () => {
    const { world, ask } = setup();
    const parent = seedReady(world);

    const { background } = await ask({ parentId: parent.id, prompt: 'Tire as pessoas' });

    expect(background).toMatchObject({ parentId: parent.id, prompt: 'Tire as pessoas' });
  });

  it('sem fundo de origem, a mesma descrição é recusada', async () => {
    const { ask } = setup();

    expect(await httpFailure(ask({ prompt: 'Tire as pessoas' }))).toMatchObject({
      status: 422,
      body: { code: 'SPOT_COMPOSE_BACKGROUND_PROMPT_REFUSED' },
    });
  });

  it.each([
    ['inexistente', () => randomUUID()],
    ['de outro formato', (id: string) => id],
  ])('fundo de origem %s: 422 PARENT_INVALID, sem job', async (_case, pick) => {
    const { world, ask } = setup();
    const parent = seedReady(world);

    const failure = await httpFailure(ask({ parentId: pick(parent.id), format: '4:5' }));

    expect(failure).toMatchObject({
      status: 422,
      body: { code: 'SPOT_COMPOSE_BACKGROUND_PARENT_INVALID' },
    });
    expect(world.queue.publish).not.toHaveBeenCalled();
  });
});
