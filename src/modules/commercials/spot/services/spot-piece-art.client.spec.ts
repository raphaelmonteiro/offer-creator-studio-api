import { HttpException } from '@nestjs/common';
import * as sharp from 'sharp';
import { Client } from '../../../clients/entities/client.entity';
import { toPx } from './spot-piece-svg';
import { layoutOfDescriptor } from '../domain/spot-piece-coverage';
import { SpotPieceArtService } from './spot-piece-art.service';
import { SharpSpotPieceRenderer } from './spot-piece-sharp.renderer';

const A = '11111111-1111-4111-8111-111111111111';
const C = '22222222-2222-4222-8222-222222222222';
const dto = (over: Record<string, unknown> = {}) =>
  ({
    background: { type: 'solid', color: '#1f4e79' },
    format: '4:5',
    items: [{ galleryImageId: A, name: 'Arroz', price: '24.9' }],
    ...over,
  }) as never;

const solid = (rgb: { r: number; g: number; b: number }, width = 300, height = 200) =>
  sharp({ create: { width, height, channels: 3, background: rgb } })
    .png()
    .toBuffer();

function setup(
  opts: { client?: Partial<Client> | null; bytes?: Record<string, Buffer | null> } = {},
) {
  const saved: Array<Record<string, unknown>> = [];
  const clientRepo = {
    findOneBy: jest.fn(async () => (opts.client === undefined ? null : opts.client)),
  };
  const assetRepo = {
    createQueryBuilder: () => {
      const qb: Record<string, jest.Mock> = {};
      for (const m of ['where', 'andWhere', 'orderBy']) qb[m] = jest.fn().mockReturnValue(qb);
      qb.getOne = jest.fn().mockResolvedValue(null);
      return qb;
    },
    save: jest.fn(async (row: Record<string, unknown>) => {
      saved.push(row);
      return { id: 'asset-1', ...row };
    }),
  };
  const dataSource = {
    getRepository: (entity: unknown) => (entity === Client ? clientRepo : assetRepo),
  };
  const storage = {
    readUploadsFile: jest.fn(async (url: string) =>
      opts.bytes && url in opts.bytes ? opts.bytes[url] : Buffer.from('p'),
    ),
    saveFile: jest.fn(async (_d: string, name: string) => `/uploads/art/${name}`),
  };
  const gallery = {
    resolve: jest.fn(async (items: Array<Record<string, string>>) =>
      items.map((i) => ({ ...i, price: '24,90', unit: null, imageUrl: '/uploads/gallery/a.png' })),
    ),
  };
  const renderer = {
    render: jest.fn(async () => Buffer.from('png')),
    isAvailable: jest.fn().mockResolvedValue(true),
  };
  const service = new SpotPieceArtService(
    dataSource as never,
    storage as never,
    gallery as never,
    renderer as never,
  );
  return { service, clientRepo, assetRepo, storage, renderer, saved };
}

const withLogo = { id: C, name: 'Mercado Sol', logoUrl: '/uploads/clients/logo.png' };

describe('SpotPieceArtService: logo do cliente (1.6)', () => {
  beforeEach(() => {
    process.env.MC_FORMATS = 'spot';
  });
  afterEach(() => {
    delete process.env.MC_FORMATS;
  });

  it('sem clientId: sem faixa de logo e nenhuma consulta a clientes', async () => {
    const { service, clientRepo, renderer } = setup();
    const view = await service.assemble('u1', dto());
    expect(clientRepo.findOneBy).not.toHaveBeenCalled();
    expect(view.piece.client).toBeNull();
    expect(view.coverage.regions.some((r) => r.kind === 'logo')).toBe(false);
    expect(renderer.render).toHaveBeenCalledWith(expect.objectContaining({ logo: null }));
  });

  it('com cliente: descritor congela id/nome/logoUrl, cobertura traz a região logo e a janela não a toca', async () => {
    const { service, renderer, saved } = setup({ client: withLogo });
    const view = await service.assemble('u1', dto({ clientId: C }));
    expect(view.piece.client).toEqual(withLogo);
    const logo = view.coverage.regions.find((r) => r.kind === 'logo');
    expect(logo).toMatchObject({ offerIndex: null });
    const w = view.window;
    const b = logo!.box;
    const apart = b.y + b.h <= w.y || w.y + w.h <= b.y || b.x + b.w <= w.x || w.x + w.w <= b.x;
    expect(apart).toBe(true);
    expect(renderer.render).toHaveBeenCalledWith(
      expect.objectContaining({ logo: expect.any(Buffer) }),
    );
    expect(saved[0].metadata).toMatchObject({ piece: { client: withLogo } });
  });

  it('cliente inexistente → 404 CLIENT_NOT_FOUND, nada desenhado nem gravado', async () => {
    const { service, assetRepo, storage, renderer } = setup({ client: null });
    const err = (await service
      .assemble('u1', dto({ clientId: C }))
      .catch((e) => e)) as HttpException;
    expect(err.getStatus()).toBe(404);
    expect(err.getResponse()).toMatchObject({
      code: 'CLIENT_NOT_FOUND',
      message: 'Cliente não encontrado.',
      details: { clientId: C },
    });
    expect(renderer.render).not.toHaveBeenCalled();
    expect(storage.saveFile).not.toHaveBeenCalled();
    expect(assetRepo.save).not.toHaveBeenCalled();
  });

  it.each([null, '', '   '])(
    'cliente sem logo (%p) → 422 SPOT_CLIENT_LOGO_MISSING',
    async (logoUrl) => {
      const { service, assetRepo, storage } = setup({ client: { ...withLogo, logoUrl } });
      const err = (await service
        .assemble('u1', dto({ clientId: C }))
        .catch((e) => e)) as HttpException;
      expect(err.getStatus()).toBe(422);
      expect(err.getResponse()).toMatchObject({
        code: 'SPOT_CLIENT_LOGO_MISSING',
        message: 'O cliente não tem logo cadastrado.',
        details: { clientId: C },
      });
      expect(storage.saveFile).not.toHaveBeenCalled();
      expect(assetRepo.save).not.toHaveBeenCalled();
    },
  );

  it('logo ausente no disco → 422 SPOT_GENERATED_ART_IMAGE_UNREADABLE (target logo), nada gravado', async () => {
    const { service, assetRepo, storage } = setup({
      client: withLogo,
      bytes: { [withLogo.logoUrl]: null },
    });
    const err = (await service
      .assemble('u1', dto({ clientId: C }))
      .catch((e) => e)) as HttpException;
    expect(err.getStatus()).toBe(422);
    expect(err.getResponse()).toMatchObject({
      code: 'SPOT_GENERATED_ART_IMAGE_UNREADABLE',
      details: { target: 'logo' },
    });
    expect(storage.saveFile).not.toHaveBeenCalled();
    expect(assetRepo.save).not.toHaveBeenCalled();
  });

  it('o logo muda o descritor: hashes diferentes com e sem cliente', async () => {
    const a = setup({ client: withLogo });
    await a.service.assemble('u1', dto({ clientId: C }));
    const b = setup();
    await b.service.assemble('u1', dto());
    const hash = (s: { saved: Array<Record<string, unknown>> }) =>
      (s.saved[0].metadata as { descriptorHash: string }).descriptorHash;
    expect(hash(a)).not.toBe(hash(b));
  });

  it('render real com sharp: o logo PNG de teste aparece na faixa e a janela segue só com o fundo', async () => {
    const real = new SharpSpotPieceRenderer();
    if (!(await real.isAvailable())) return; // sem fonte de texto no ambiente (mesmo critério do renderer)
    const logoPng = await solid({ r: 250, g: 20, b: 20 }, 400, 120);
    const photo = await solid({ r: 20, g: 200, b: 20 });
    const { service, renderer, storage } = setup({
      client: withLogo,
      bytes: { [withLogo.logoUrl]: logoPng, '/uploads/gallery/a.png': photo },
    });
    let png: Buffer | undefined;
    (renderer.render as jest.Mock).mockImplementation(
      async (req) => (png = await real.render(req)),
    );
    const view = await service.assemble('u1', dto({ clientId: C }));
    expect(storage.saveFile).toHaveBeenCalledTimes(1);
    const layout = layoutOfDescriptor(view.piece);
    const raw = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const px = (x: number, y: number) => {
      const at = (y * raw.info.width + x) * raw.info.channels;
      return [raw.data[at], raw.data[at + 1], raw.data[at + 2]];
    };
    const logoBox = toPx(layout.logo!, layout);
    const win = toPx(layout.window, layout);
    expect(
      px(
        logoBox.left + Math.floor(logoBox.width / 2),
        logoBox.top + Math.floor(logoBox.height / 2),
      ),
    ).toEqual([250, 20, 20]);
    expect(px(win.left + Math.floor(win.width / 2), win.top + Math.floor(win.height / 2))).toEqual([
      0x1f, 0x4e, 0x79,
    ]);
  });
});
