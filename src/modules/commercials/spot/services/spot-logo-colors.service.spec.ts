import { randomUUID } from 'crypto';
import * as sharp from 'sharp';
import { DataSource } from 'typeorm';
import type { McStorageService } from '../../services/mc-storage.service';
import { bomPrecoLogoPng } from '../../../../shared/testing/spot-compose-seed-logo.testutil';
import { httpFailure } from './spot-compose-draft.testutil';
import { SpotLogoColorsService } from './spot-logo-colors.service';

/** Um PNG de 100 × 100: a metade de cima na primeira cor, a de baixo na segunda (`null` é transparente). */
function logoPng(top: string | null, bottom?: string | null): Promise<Buffer> {
  const fill = (hex: string | null) =>
    hex
      ? {
          r: parseInt(hex.slice(1, 3), 16),
          g: parseInt(hex.slice(3, 5), 16),
          b: parseInt(hex.slice(5, 7), 16),
          alpha: 1,
        }
      : { r: 0, g: 0, b: 0, alpha: 0 };
  return sharp({ create: { width: 100, height: 100, channels: 4, background: fill(top) } })
    .composite(
      bottom === undefined
        ? []
        : [
            {
              input: {
                create: { width: 100, height: 50, channels: 4, background: fill(bottom) },
              },
              top: 50,
              left: 0,
            },
          ],
    )
    .png()
    .toBuffer();
}

function setup(
  clients: Array<{ id: string; logoUrl: string | null; userId?: string }>,
  files: Record<string, Buffer>,
) {
  const findOneBy = jest.fn(
    async ({ id }: { id: string }) => clients.find((client) => client.id === id) ?? null,
  );
  const dataSource = { getRepository: () => ({ findOneBy }) } as unknown as DataSource;
  const storage = {
    readUploadsFile: jest.fn(async (url: string) => files[url] ?? null),
  };
  return {
    storage,
    findOneBy,
    service: new SpotLogoColorsService(dataSource, storage as unknown as McStorageService),
  };
}

const ID = randomUUID();
const URL = '/uploads/clients/bom-preco.png';

describe('SpotLogoColorsService.colorsOf', () => {
  it('logo verde e vermelho: hasLogo e as duas cores, em maiúsculas e da maior área para a menor', async () => {
    const { service } = setup([{ id: ID, logoUrl: URL }], {
      [URL]: await logoPng('#166534', '#D7261E'),
    });

    expect(await service.colorsOf(ID)).toEqual({
      clientId: ID,
      hasLogo: true,
      colors: [
        { name: 'Verde do logo', color: '#166534' },
        { name: 'Vermelho do logo', color: '#D7261E' },
      ],
    });
  });

  it('o logo da semente (Mercado Bom Preço, com texto branco e cantos transparentes): Verde #166534 e Vermelho #D7261E', async () => {
    const { service } = setup([{ id: ID, logoUrl: URL }], { [URL]: await bomPrecoLogoPng() });

    expect((await service.colorsOf(ID)).colors).toEqual([
      { name: 'Verde do logo', color: '#166534' },
      { name: 'Vermelho do logo', color: '#D7261E' },
    ]);
  });

  it('logo com fundo transparente: ignora o transparente e acha a cor', async () => {
    const { service } = setup([{ id: ID, logoUrl: URL }], {
      [URL]: await logoPng(null, '#D7261E'),
    });

    expect((await service.colorsOf(ID)).colors).toEqual([
      { name: 'Vermelho do logo', color: '#D7261E' },
    ]);
  });

  it('logo só branco ou só transparente: hasLogo true e colors vazio', async () => {
    const white = setup([{ id: ID, logoUrl: URL }], { [URL]: await logoPng('#FFFFFF') });
    const clear = setup([{ id: ID, logoUrl: URL }], { [URL]: await logoPng(null) });

    expect(await white.service.colorsOf(ID)).toEqual({ clientId: ID, hasLogo: true, colors: [] });
    expect(await clear.service.colorsOf(ID)).toEqual({ clientId: ID, hasLogo: true, colors: [] });
  });

  it('dois verdes distantes: "Verde do logo" e "Verde do logo 2"', async () => {
    const { service } = setup([{ id: ID, logoUrl: URL }], {
      [URL]: await logoPng('#166534', '#4ADE80'),
    });

    expect((await service.colorsOf(ID)).colors.map((color) => color.name)).toEqual([
      'Verde do logo',
      'Verde do logo 2',
    ]);
  });

  it('Cliente cadastrado por outro usuário: a consulta é só pelo id do cliente, e quem pede recebe as mesmas cores', async () => {
    const ownerA = randomUUID();
    const { service, findOneBy } = setup([{ id: ID, logoUrl: URL, userId: ownerA }], {
      [URL]: await logoPng('#166534', '#D7261E'),
    });

    const forUserB = await service.colorsOf(ID);

    expect(findOneBy).toHaveBeenCalledWith({ id: ID });
    expect(forUserB.colors.map((color) => color.color)).toEqual(['#166534', '#D7261E']);
    expect(await service.colorsOf(ID)).toEqual(forUserB);
  });

  it('Cliente inexistente ou apagado é 404 CLIENT_NOT_FOUND', async () => {
    const { service, storage } = setup([], {});

    expect(await httpFailure(service.colorsOf(ID))).toMatchObject({
      status: 404,
      body: {
        code: 'CLIENT_NOT_FOUND',
        message: 'Cliente não encontrado.',
        details: { clientId: ID },
      },
    });
    expect(storage.readUploadsFile).not.toHaveBeenCalled();
  });

  it('cliente sem logo cadastrado (nulo ou em branco): hasLogo false, sem ler arquivo e sem 422', async () => {
    const { service, storage } = setup(
      [
        { id: ID, logoUrl: null },
        { id: 'b', logoUrl: '  ' },
      ],
      {},
    );

    expect(await service.colorsOf(ID)).toEqual({ clientId: ID, hasLogo: false, colors: [] });
    expect(await service.colorsOf('b')).toEqual({ clientId: 'b', hasLogo: false, colors: [] });
    expect(storage.readUploadsFile).not.toHaveBeenCalled();
  });

  it('arquivo do logo sumiu: hasLogo false, sem erro, e o resultado não fica no cache (o arquivo pode voltar)', async () => {
    const files: Record<string, Buffer> = {};
    const { service, storage } = setup([{ id: ID, logoUrl: URL }], files);

    expect(await service.colorsOf(ID)).toEqual({ clientId: ID, hasLogo: false, colors: [] });
    files[URL] = await logoPng('#166534');

    expect((await service.colorsOf(ID)).hasLogo).toBe(true);
    expect(storage.readUploadsFile).toHaveBeenCalledTimes(2);
  });

  it('arquivo que não é imagem: hasLogo true e colors vazio, sem erro 500', async () => {
    const { service } = setup([{ id: ID, logoUrl: URL }], {
      [URL]: Buffer.from('não sou uma imagem'),
    });

    expect(await service.colorsOf(ID)).toEqual({ clientId: ID, hasLogo: true, colors: [] });
  });

  it('cache por cliente e logoUrl: o mesmo logo lê o arquivo uma vez; outra URL lê de novo', async () => {
    const clients = [{ id: ID, logoUrl: URL }];
    const { service, storage } = setup(clients, {
      [URL]: await logoPng('#166534'),
      '/uploads/clients/novo.png': await logoPng('#1D4ED8'),
    });

    await service.colorsOf(ID);
    await service.colorsOf(ID);
    expect(storage.readUploadsFile).toHaveBeenCalledTimes(1);

    clients[0].logoUrl = '/uploads/clients/novo.png';
    expect((await service.colorsOf(ID)).colors).toEqual([
      { name: 'Azul do logo', color: '#1D4ED8' },
    ]);
    expect(storage.readUploadsFile).toHaveBeenCalledTimes(2);
  });
});
