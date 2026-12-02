import { HttpException } from '@nestjs/common';
import { SpotPieceArtService } from './spot-piece-art.service';
import { SpotPieceRenderer } from './spot-piece-renderer';

const A = '11111111-1111-4111-8111-111111111111';
const dto = (over: Record<string, unknown> = {}) =>
  ({
    background: { type: 'solid', color: '#1f4e79' },
    format: '4:5',
    items: [{ galleryImageId: A, name: 'Arroz', price: '24.9' }],
    ...over,
  }) as never;

function setup(
  opts: { existing?: object | null; available?: boolean; photo?: Buffer | null } = {},
) {
  const order: string[] = [];
  const saved: Array<Record<string, unknown>> = [];
  const qb: Record<string, jest.Mock> = {};
  for (const m of ['where', 'andWhere', 'orderBy']) qb[m] = jest.fn().mockReturnValue(qb);
  qb.getOne = jest.fn().mockResolvedValue(opts.existing ?? null);
  const repo = {
    createQueryBuilder: () => qb,
    findOneBy: jest.fn(),
    save: jest.fn(async (row: Record<string, unknown>) => {
      order.push('insert');
      saved.push(row);
      return { id: 'asset-1', ...row };
    }),
  };
  const renderer: SpotPieceRenderer = {
    render: jest.fn(async () => {
      order.push('render');
      return Buffer.from('png');
    }),
    isAvailable: jest.fn().mockResolvedValue(opts.available ?? true),
  };
  const storage = {
    readUploadsFile: jest
      .fn()
      .mockResolvedValue(opts.photo === undefined ? Buffer.from('p') : opts.photo),
    saveFile: jest.fn(async (_d: string, name: string) => {
      order.push('save');
      return `/uploads/commercials/art/u1/${name}`;
    }),
  };
  const gallery = {
    resolve: jest.fn(async (items: Array<Record<string, string>>) =>
      items.map((i) => ({ ...i, price: '24,90', unit: null, imageUrl: '/uploads/gallery/a.png' })),
    ),
  };
  const service = new SpotPieceArtService(
    { getRepository: () => repo } as never,
    storage as never,
    gallery as never,
    renderer,
  );
  return { service, repo, renderer, storage, gallery, order, saved, qb };
}

beforeEach(() => {
  process.env.MC_FORMATS = 'spot';
});
afterEach(() => {
  delete process.env.MC_FORMATS;
});

describe('SpotPieceArtService.assemble', () => {
  it('monta: renderiza, grava o arquivo ANTES do insert e devolve a prévia com cobertura e janela', async () => {
    const { service, order, saved } = setup();
    const view = await service.assemble('u1', dto());
    expect(order).toEqual(['render', 'save', 'insert']);
    expect(saved[0]).toMatchObject({
      userId: 'u1',
      kind: 'video_art',
      origin: 'code_generated',
      status: 'ready',
      mimeType: 'image/png',
      width: 1080,
      height: 1350,
    });
    expect(saved[0].metadata).toMatchObject({
      aspectRatio: '4:5',
      piece: { background: { color: '#1F4E79' }, format: '4:5' },
    });
    expect(view).toMatchObject({
      assetId: 'asset-1',
      reused: false,
      aspectRatio: '4:5',
      widthPx: 1080,
      heightPx: 1350,
      coverage: { status: 'confirmed', source: 'layout' },
    });
    expect(view.coverage.regions.map((r) => r.kind)).toEqual(['photo', 'name', 'price']);
    expect(view.window.w).toBe(0.46);
    expect(view.piece.items[0]).toMatchObject({ price: '24,90', unit: null });
  });

  it('repetição do mesmo descritor devolve o mesmo asset, reused:true e nenhum render novo', async () => {
    const first = setup();
    await first.service.assemble('u1', dto());
    const existing = first.saved[0];
    const { service, renderer, storage, repo } = setup({
      existing: { id: 'asset-1', ...existing },
    });
    const view = await service.assemble('u1', dto());
    expect(view.reused).toBe(true);
    expect(view.assetId).toBe('asset-1');
    expect(renderer.render).not.toHaveBeenCalled();
    expect(storage.saveFile).not.toHaveBeenCalled();
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('consulta de reaproveitamento é escopada ao usuário e ao hash do descritor', async () => {
    const { service, qb } = setup();
    await service.assemble('u1', dto());
    expect(qb.where).toHaveBeenCalledWith('asset.userId = :userId', { userId: 'u1' });
    expect(qb.andWhere).toHaveBeenCalledWith(expect.stringContaining('descriptorHash'), {
      hash: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
  });

  it('spot fora de MC_FORMATS → 422 FORMAT_NOT_ENABLED, nada gravado', async () => {
    delete process.env.MC_FORMATS;
    const { service, repo, gallery } = setup();
    const err = (await service.assemble('u1', dto()).catch((e) => e)) as HttpException;
    expect(err.getStatus()).toBe(422);
    expect(err.getResponse()).toMatchObject({ code: 'FORMAT_NOT_ENABLED' });
    expect(gallery.resolve).not.toHaveBeenCalled();
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('renderizador indisponível → 422 RENDER_UNAVAILABLE (missing fonts), sem asset nem arquivo', async () => {
    const { service, repo, storage } = setup({ available: false });
    const err = (await service.assemble('u1', dto()).catch((e) => e)) as HttpException;
    expect(err.getStatus()).toBe(422);
    expect(err.getResponse()).toMatchObject({
      code: 'RENDER_UNAVAILABLE',
      details: { missing: ['fonts'] },
    });
    expect(storage.saveFile).not.toHaveBeenCalled();
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('falha do render não grava arquivo nem asset', async () => {
    const { service, renderer, repo, storage } = setup();
    (renderer.render as jest.Mock).mockRejectedValueOnce(new Error('boom'));
    await expect(service.assemble('u1', dto())).rejects.toThrow('boom');
    expect(storage.saveFile).not.toHaveBeenCalled();
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('arquivo da foto ausente no disco → 422 SPOT_GENERATED_ART_IMAGE_UNREADABLE com itemIndex', async () => {
    const { service, repo } = setup({ photo: null });
    const err = (await service.assemble('u1', dto()).catch((e) => e)) as HttpException;
    expect(err.getStatus()).toBe(422);
    expect(err.getResponse()).toMatchObject({
      code: 'SPOT_GENERATED_ART_IMAGE_UNREADABLE',
      details: { itemIndex: 0, target: 'item' },
    });
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('erro de regra dos itens (contagem/nome/foto) sai como veio do resolvedor, antes de renderizar', async () => {
    const { service, gallery, renderer } = setup();
    gallery.resolve.mockRejectedValueOnce(
      new HttpException({ code: 'SPOT_GALLERY_IMAGE_NOT_FOUND' }, 404),
    );
    await expect(service.assemble('u1', dto())).rejects.toMatchObject({ status: 404 });
    expect(renderer.render).not.toHaveBeenCalled();
  });
});

describe('SpotPieceArtService.regenerate', () => {
  const descriptor = {
    layoutVersion: 1,
    background: { type: 'solid', color: '#000000' },
    format: '4:5',
    client: null,
    items: [{ galleryImageId: A, imageUrl: '/u/a.png', name: 'Arroz', price: '5,00', unit: null }],
  } as never;

  it('desenha um asset novo e devolve assetId e hash do PNG', async () => {
    const { service, renderer } = setup();
    const out = await service.regenerate('u1', descriptor);
    expect(out.assetId).toBe('asset-1');
    expect(out.contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(renderer.render).toHaveBeenCalledTimes(1);
  });

  it('o mesmo descritor reaproveita o asset (repetição do confirm não re-renderiza)', async () => {
    const { service, renderer } = setup({
      existing: { id: 'asset-9', contentHash: 'h9', metadata: {} },
    });
    expect(await service.regenerate('u1', descriptor)).toEqual({
      assetId: 'asset-9',
      contentHash: 'h9',
    });
    expect(renderer.render).not.toHaveBeenCalled();
  });
});

describe('SpotPieceArtService.get', () => {
  const piece = {
    layoutVersion: 1,
    background: { type: 'solid', color: '#000000' },
    format: '9:16',
    client: null,
    items: [{ galleryImageId: A, imageUrl: '/u/a.png', name: 'Arroz', price: '5,00', unit: null }],
  };

  it('relê a peça: reused:true, mesma cobertura e janela do layout', async () => {
    const { service, repo } = setup();
    repo.findOneBy.mockResolvedValue({ id: 'a1', fileUrl: '/uploads/x.png', metadata: { piece } });
    const view = await service.get('u1', 'a1');
    expect(repo.findOneBy).toHaveBeenCalledWith({ id: 'a1', userId: 'u1', kind: 'video_art' });
    expect(view).toMatchObject({
      assetId: 'a1',
      reused: true,
      heightPx: 1920,
      url: '/uploads/x.png',
    });
    expect(view.window.w).toBe(0.5);
  });

  it('inexistente, de outro usuário ou arte comum (sem piece) → 404 SPOT_GENERATED_ART_NOT_FOUND', async () => {
    const { service, repo } = setup();
    repo.findOneBy.mockResolvedValueOnce(null);
    await expect(service.get('u1', 'a1')).rejects.toMatchObject({
      status: 404,
      response: { code: 'SPOT_GENERATED_ART_NOT_FOUND' },
    });
    repo.findOneBy.mockResolvedValueOnce({ id: 'a1', metadata: { aspectRatio: '4:5' } });
    await expect(service.get('u1', 'a1')).rejects.toMatchObject({ status: 404 });
  });
});
