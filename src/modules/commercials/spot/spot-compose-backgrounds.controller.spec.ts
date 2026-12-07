import { HttpException, ParseUUIDPipe } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import type { Response } from 'express';
import { randomUUID } from 'crypto';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { routeParam } from '../../../shared/testing/route-param.testutil';
import { McEnabledGuard } from '../mc-enabled.guard';
import type { SpotBackgroundListService } from './services/spot-background-list.service';
import type { SpotLogoColorsService } from './services/spot-logo-colors.service';
import type { SpotBackgroundRequestService } from './services/spot-background-request.service';
import { backgroundRow } from './services/spot-background.testutil';
import { SpotComposeBackgroundsController } from './spot-compose-backgrounds.controller';
import { SpotComposedEnabledGuard } from './spot-composed-enabled.guard';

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

  it('Modo desligado: as três rotas ficam atrás de JWT, MC e do modo composto, nessa ordem, e o modo desligado é 404 SPOT_COMPOSED_DISABLED', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, SpotComposeBackgroundsController)).toEqual([
      JwtAuthGuard,
      McEnabledGuard,
      SpotComposedEnabledGuard,
    ]);
    process.env.MC_SPOT_COMPOSED_ENABLED = 'false';

    expect(() => new SpotComposedEnabledGuard().canActivate()).toThrow(
      expect.objectContaining({
        status: 404,
        response: { code: 'SPOT_COMPOSED_DISABLED', message: 'Recurso não disponível' },
      }),
    );
  });

  it('pedido novo: devolve a geração com replayed false e deixa o 202 do decorador', async () => {
    const { controller, res, status, requests, row } = setup(false);

    const result = await controller.request(USER, DRAFT, body(), res);

    expect(result).toMatchObject({ id: row.id, status: 'generating', replayed: false });
    expect(status).not.toHaveBeenCalled();
    expect(requests.request).toHaveBeenCalledWith(
      { userId: USER.id, draftId: DRAFT },
      expect.objectContaining({ format: '9:16', prompt: 'Raios de sol verdes' }),
      expect.objectContaining({ aiBackgroundsMax: 15, aiBackgroundUnitUsd: 0.13 }),
    );
  });

  it('a mesma requestKey: responde 200 com replayed true', async () => {
    const { controller, res, status } = setup(true);

    const result = await controller.request(USER, DRAFT, body(), res);

    expect(status).toHaveBeenCalledWith(200);
    expect(result.replayed).toBe(true);
  });

  it('corpo inválido é 400 antes de qualquer serviço e nada é pedido', async () => {
    const { controller, res, requests } = setup(false);

    await expect(
      controller.request(USER, DRAFT, { ...body(), prompt: '' }, res),
    ).rejects.toBeInstanceOf(HttpException);
    await expect(
      controller.request(USER, DRAFT, { ...body(), model: 'x' }, res),
    ).rejects.toMatchObject({
      response: { code: 'SPOT_COMPOSE_BACKGROUND_REQUEST_INVALID', details: { field: 'model' } },
    });
    expect(requests.request).not.toHaveBeenCalled();
  });

  it('Pedido aceito: a resposta é o objeto de geração da lista mais replayed, sem provedor, modelo, custo nem requestKey', async () => {
    const { controller, res, row } = setup(false);

    const accepted = await controller.request(USER, DRAFT, body(), res);

    expect(accepted).toEqual({
      id: row.id,
      status: 'generating',
      format: '9:16',
      prompt: 'Raios de sol verdes',
      parentId: null,
      imageUrl: null,
      thumbUrl: null,
      width: null,
      height: null,
      failureCode: null,
      failureMessage: null,
      createdAt: row.createdAt,
      replayed: false,
    });
  });

  it('Descrição aparada: o serviço recebe a descrição sem as pontas, e as 300 letras contam depois de aparar', async () => {
    const { controller, res, requests } = setup(false);

    await controller.request(USER, DRAFT, { ...body(), prompt: '  Raios de sol verdes  ' }, res);
    await controller.request(USER, DRAFT, { ...body(), prompt: ` ${'a'.repeat(300)} ` }, res);

    expect(requests.request).toHaveBeenNthCalledWith(
      1,
      expect.anything(),
      expect.objectContaining({ prompt: 'Raios de sol verdes' }),
      expect.anything(),
    );
    expect(requests.request).toHaveBeenNthCalledWith(
      2,
      expect.anything(),
      expect.objectContaining({ prompt: 'a'.repeat(300) }),
      expect.anything(),
    );
  });

  it('a lista usa o usuário do token e a configuração do modo', async () => {
    const { controller, lists } = setup(false);

    await controller.list(USER, DRAFT);

    expect(lists.list).toHaveBeenCalledWith(
      { userId: USER.id, draftId: DRAFT },
      expect.objectContaining({ aiBackgroundsMax: 15 }),
    );
  });

  it('as cores do logo vão pelo id do cliente da rota', async () => {
    const { controller, logoColors } = setup(false);
    const client = randomUUID();

    await controller.logoColorsOf(client);

    expect(logoColors.colorsOf).toHaveBeenCalledWith(client);
  });

  describe('Id malformado: as três rotas passam o id pelo ParseUUIDPipe, antes de qualquer serviço', () => {
    it.each([
      ['request', 'id'],
      ['list', 'id'],
      ['logoColorsOf', 'clientId'],
    ])('%s: o parâmetro %s', (method, name) => {
      expect(routeParam(SpotComposeBackgroundsController, method, name)?.pipes).toContain(
        ParseUUIDPipe,
      );
    });

    it('o pipe recusa "3f2a" com o 400 das rotas da 56, sem código do fundo, e deixa passar um uuid', async () => {
      const pipe = new ParseUUIDPipe();
      const meta = { type: 'param' as const, metatype: String, data: 'id' };

      await expect(pipe.transform('3f2a', meta)).rejects.toMatchObject({ status: 400 });
      await expect(pipe.transform('3f2a', meta)).rejects.not.toMatchObject({
        response: { code: expect.stringContaining('BACKGROUND') },
      });
      await expect(pipe.transform(DRAFT, meta)).resolves.toBe(DRAFT);
    });
  });
});
