import { HttpException } from '@nestjs/common';
import type { Response } from 'express';
import { randomUUID } from 'crypto';
import type { SpotBackgroundListService } from './services/spot-background-list.service';
import type { SpotLogoColorsService } from './services/spot-logo-colors.service';
import type { SpotBackgroundRequestService } from './services/spot-background-request.service';
import { backgroundRow } from './services/spot-background.testutil';
import { SpotComposeBackgroundsController } from './spot-compose-backgrounds.controller';

const USER = { id: randomUUID() };
const DRAFT = randomUUID();
const body = () => ({ requestKey: randomUUID(), format: '9:16', prompt: 'Raios de sol verdes' });

function setup(replayed: boolean) {
  const row = backgroundRow({ draftId: DRAFT });
  const requests = { request: jest.fn(async () => ({ background: row, replayed })) };
  const lists = { list: jest.fn(async () => ({ items: [], count: 0 })) };
  const logoColors = { colorsOf: jest.fn(async () => ({ hasLogo: false, colors: [] })) };
  const controller = new SpotComposeBackgroundsController(
    requests as unknown as SpotBackgroundRequestService,
    lists as unknown as SpotBackgroundListService,
    logoColors as unknown as SpotLogoColorsService,
  );
  const res = { status: jest.fn() };
  return {
    controller,
    requests,
    lists,
    logoColors,
    res: res as unknown as Response,
    status: res.status,
    row,
  };
}

describe('SpotComposeBackgroundsController', () => {
  beforeEach(() => {
    process.env.MC_FORMATS = 'spot';
    process.env.MC_SPOT_COMPOSED_ENABLED = 'true';
  });
  afterEach(() => {
    delete process.env.MC_FORMATS;
    delete process.env.MC_SPOT_COMPOSED_ENABLED;
  });

  it('pedido novo: devolve a geração com replayed false e deixa o 202 do decorador', async () => {
    const { controller, res, status, requests, row } = setup(false);

    const result = await controller.request(USER, DRAFT, body(), res);

    expect(result).toMatchObject({ id: row.id, status: 'generating', replayed: false });
    expect(status).not.toHaveBeenCalled();
    expect(requests.request).toHaveBeenCalledWith(
      { userId: USER.id, draftId: DRAFT },
      expect.objectContaining({ format: '9:16', prompt: 'Raios de sol verdes' }),
      expect.objectContaining({ aiBackgroundsMax: 4, aiBackgroundUnitUsd: 0.13 }),
    );
  });

  it('a mesma requestKey: responde 200 com replayed true', async () => {
    const { controller, res, status } = setup(true);

    const result = await controller.request(USER, DRAFT, body(), res);

    expect(status).toHaveBeenCalledWith(200);
    expect(result.replayed).toBe(true);
  });

  it('corpo inválido é 400 antes de qualquer serviço, e a resposta não leva campo interno da entidade', async () => {
    const { controller, res, requests } = setup(false);

    await expect(
      controller.request(USER, DRAFT, { ...body(), prompt: '' }, res),
    ).rejects.toBeInstanceOf(HttpException);
    expect(requests.request).not.toHaveBeenCalled();
    const ok = await controller.request(USER, DRAFT, body(), res);
    expect(Object.keys(ok).sort()).toEqual([
      'createdAt',
      'failureCode',
      'failureMessage',
      'format',
      'height',
      'id',
      'imageUrl',
      'prompt',
      'replayed',
      'status',
      'thumbUrl',
      'width',
    ]);
  });

  it('a lista usa o usuário do token e a configuração do modo', async () => {
    const { controller, lists } = setup(false);

    await controller.list(USER, DRAFT);

    expect(lists.list).toHaveBeenCalledWith(
      { userId: USER.id, draftId: DRAFT },
      expect.objectContaining({ aiBackgroundsMax: 4 }),
    );
  });

  it('as cores do logo vão pelo id do cliente da rota', async () => {
    const { controller, logoColors } = setup(false);
    const client = randomUUID();

    await controller.logoColorsOf(client);

    expect(logoColors.colorsOf).toHaveBeenCalledWith(client);
  });
});
