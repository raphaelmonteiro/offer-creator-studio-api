import { randomUUID } from 'crypto';
import { McSpotComposeBackground } from '../entities/mc-spot-compose-background.entity';
import { SPOT_BACKGROUND_EXPIRE_MS } from '../domain/spot-background-status';
import { httpFailure } from './spot-compose-draft.testutil';
import { SpotBackgroundListService } from './spot-background-list.service';
import {
  spotComposeDraftNotFound,
  type SpotComposeDraftService,
} from './spot-compose-draft.service';
import { backgroundRow, backgroundWorld } from './spot-background.testutil';
import { OTHER_USER, USER } from './spot-compose-draft.testutil';

const NOW = new Date('2026-12-04T12:00:00Z');
const minutesAgo = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000);

function setup(draft = {}) {
  const world = backgroundWorld(draft);
  const drafts = {
    findOwned: async (userId: string, id: string) => {
      const found = world.drafts.find((row) => row.id === id && row.userId === userId);
      if (!found) throw spotComposeDraftNotFound();
      return found;
    },
  } as unknown as SpotComposeDraftService;
  const service = new SpotBackgroundListService(world.dataSource, drafts);
  const list = (user = USER) =>
    service.list({ userId: user, draftId: world.draftId }, world.config, NOW);
  const seed = (over: Partial<McSpotComposeBackground>) =>
    world.backgrounds.push(backgroundRow({ draftId: world.draftId, ...over }));
  return { world, list, seed };
}

describe('SpotBackgroundListService.list', () => {
  it('rascunho sem geração: items vazio, restam 4 e spentUsd 0', async () => {
    const { list } = setup();

    expect(await list()).toEqual({
      items: [],
      count: 0,
      readyCount: 0,
      max: 4,
      remaining: 4,
      attempts: 0,
      unitUsd: 0.13,
      spentUsd: 0,
      generating: false,
    });
  });

  it('2 prontas: o resumo da D-15 e cada item sem campo interno (usuário, rascunho, chave, provedor, custo)', async () => {
    const { list, seed } = setup();
    seed({
      status: 'ready',
      imageUrl: '/uploads/commercials/spot-compose/d/1.png',
      thumbUrl: '/uploads/commercials/spot-compose/d/1-thumb.jpg',
      width: 1080,
      height: 1920,
      provider: 'mock',
      model: 'm',
      actualUsd: 0,
      createdAt: minutesAgo(3),
    });
    seed({ status: 'ready', width: 1080, height: 1920, createdAt: minutesAgo(2) });

    const result = await list();

    expect(result).toMatchObject({
      count: 2,
      readyCount: 2,
      max: 4,
      remaining: 2,
      unitUsd: 0.13,
      spentUsd: 0.26,
      generating: false,
    });
    expect(Object.keys(result.items[0]).sort()).toEqual([
      'createdAt',
      'failureCode',
      'failureMessage',
      'format',
      'height',
      'id',
      'imageUrl',
      'parentId',
      'prompt',
      'status',
      'thumbUrl',
      'width',
    ]);
    expect(result.items[0]).toMatchObject({
      status: 'ready',
      imageUrl: '/uploads/commercials/spot-compose/d/1.png',
      failureCode: null,
      failureMessage: null,
    });
  });

  it('os itens saem em ordem de criação, mesmo gravados fora de ordem', async () => {
    const { list, seed } = setup();
    seed({ prompt: 'segunda', status: 'ready', createdAt: minutesAgo(1) });
    seed({ prompt: 'primeira', status: 'ready', createdAt: minutesAgo(9) });

    expect((await list()).items.map((item) => item.prompt)).toEqual(['primeira', 'segunda']);
  });

  it('cada falha traz a mensagem em pt-BR do código', async () => {
    const { list, seed } = setup();
    seed({ status: 'failed', failureCode: 'PROVIDER_QUOTA', createdAt: minutesAgo(5) });
    seed({ status: 'failed', failureCode: 'PROVIDER_CONTENT_POLICY', createdAt: minutesAgo(4) });
    seed({ status: 'failed', failureCode: 'PROVIDER_TIMEOUT', createdAt: minutesAgo(3) });
    seed({ status: 'failed', failureCode: 'JOB_EXPIRED', createdAt: minutesAgo(2) });

    const result = await list();

    expect(result.items.map((item) => item.failureMessage)).toEqual([
      'O gerador de fundos está indisponível no momento. Use cor ou degradê, que não têm custo.',
      'A IA recusou esta descrição. Escreva o fundo de outro jeito, sem marcas, pessoas nem temas sensíveis.',
      'Não foi possível gerar este fundo. Tente de novo ou use cor ou degradê.',
      'Não foi possível gerar este fundo. Tente de novo ou use cor ou degradê.',
    ]);
    expect(result).toMatchObject({ count: 0, attempts: 4, spentUsd: 0, generating: false });
  });

  it('geração presa há 6 min expira na leitura: volta failed com JOB_EXPIRED e generating é falso', async () => {
    const { list, seed } = setup();
    seed({ status: 'generating', createdAt: minutesAgo(6) });

    const result = await list();

    expect(result.items[0]).toMatchObject({
      status: 'failed',
      failureCode: 'JOB_EXPIRED',
      failureMessage: 'Não foi possível gerar este fundo. Tente de novo ou use cor ou degradê.',
    });
    expect(result).toMatchObject({ generating: false, count: 0, attempts: 1 });
  });

  it('geração há 4 min continua gerando e conta nas imagens; a de exatos 5 min ainda não expira', async () => {
    const { list, seed } = setup();
    seed({ status: 'generating', createdAt: minutesAgo(4) });
    expect(await list()).toMatchObject({ generating: true, count: 1, remaining: 3 });

    const edge = setup();
    edge.seed({
      status: 'generating',
      createdAt: new Date(NOW.getTime() - SPOT_BACKGROUND_EXPIRE_MS),
    });
    expect((await edge.list()).generating).toBe(true);
  });

  it('o limite configurado vale no resumo: max 2 com 2 prontas dá remaining 0', async () => {
    const { world, list, seed } = setup();
    world.config.aiBackgroundsMax = 2;
    seed({ status: 'ready' });
    seed({ status: 'ready' });

    expect(await list()).toMatchObject({ max: 2, count: 2, remaining: 0 });
  });

  it('rascunho de outro usuário é 404; rascunho convertido em vídeo ainda lista (200)', async () => {
    const { list, seed } = setup({ spotId: randomUUID() });
    seed({ status: 'ready' });

    expect(await httpFailure(list(OTHER_USER))).toMatchObject({
      status: 404,
      body: { code: 'SPOT_COMPOSE_DRAFT_NOT_FOUND' },
    });
    expect((await list()).items).toHaveLength(1);
  });
});
