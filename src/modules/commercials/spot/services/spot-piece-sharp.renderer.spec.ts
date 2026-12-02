import { execFileSync } from 'child_process';
import * as sharp from 'sharp';
import { SpotRuleError } from '../domain/spot-errors';
import { layoutSpotPiece } from '../domain/spot-piece-layout';
import { toPx } from './spot-piece-svg';
import { SharpSpotPieceRenderer, SPOT_PIECE_RENDER_TIMEOUT_MS } from './spot-piece-sharp.renderer';

const COLOR = '#1F4E79';
const solid = (rgb: { r: number; g: number; b: number }, width = 300, height = 200) =>
  sharp({ create: { width, height, channels: 3, background: rgb } })
    .png()
    .toBuffer();

const layout = (itemCount: number, format: '4:5' | '9:16' = '4:5') =>
  layoutSpotPiece({ format, itemCount, hasLogo: false, layoutVersion: 1 });

async function request(itemCount = 2, format: '4:5' | '9:16' = '4:5') {
  const photo = await solid({ r: 220, g: 30, b: 30 });
  return {
    layout: layout(itemCount, format),
    color: COLOR,
    logo: null,
    items: Array.from({ length: itemCount }, (_, i) => ({
      name: `Arroz Tio João ${i + 1}`,
      price: '24,90',
      unit: i === 0 ? 'kg' : null,
      photo,
    })),
  };
}

async function pixelAt(png: Buffer, x: number, y: number): Promise<[number, number, number]> {
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const at = (y * info.width + x) * info.channels;
  return [data[at], data[at + 1], data[at + 2]];
}

/** Jest não tem skipIf e o `it.skip` é decidido na coleta: a autoverificação roda num processo filho, síncrona. */
function fontAvailableSync(): boolean {
  const script =
    "const sharp=require('sharp');" +
    'const svg=Buffer.from(\'<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#fff"/><text x="8" y="52" font-size="56" font-weight="700" font-family="DejaVu Sans, sans-serif">A</text></svg>\');' +
    'sharp(svg).greyscale().raw().toBuffer().then(b=>process.stdout.write(String(b.some(v=>v<100))));';
  try {
    return (
      execFileSync(process.execPath, ['-e', script], { cwd: process.cwd(), encoding: 'utf8' }) ===
      'true'
    );
  } catch {
    return false;
  }
}

describe('SharpSpotPieceRenderer', () => {
  const renderer = new SharpSpotPieceRenderer();
  const fontOk = fontAvailableSync();
  const itFont = (name: string, fn: () => Promise<void>) =>
    (fontOk ? it : it.skip)(fontOk ? name : `${name} [pulado: sem fonte de texto no ambiente]`, fn);

  it('autoverificação do renderizador concorda com a checagem síncrona', async () => {
    expect(await renderer.isAvailable()).toBe(fontOk);
  });

  it('PNG com o tamanho exato de cada formato', async () => {
    for (const format of ['4:5', '9:16'] as const) {
      const png = await renderer.render(await request(3, format));
      const meta = await sharp(png).metadata();
      expect([meta.format, meta.width, meta.height]).toEqual([
        'png',
        1080,
        format === '4:5' ? 1350 : 1920,
      ]);
    }
  });

  it('fundo sólido na cor pedida e janela do personagem só com a cor de fundo', async () => {
    const req = await request(4);
    const png = await renderer.render(req);
    expect(await pixelAt(png, 2, 2)).toEqual([0x1f, 0x4e, 0x79]);
    const win = toPx(req.layout.window, req.layout);
    const { data } = await sharp(png)
      .extract(win)
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    for (let i = 0; i < data.length; i += 3) {
      expect([data[i], data[i + 1], data[i + 2]]).toEqual([0x1f, 0x4e, 0x79]);
    }
  });

  it('a foto aparece no centro da caixa photo de cada item (contain, sem cortar)', async () => {
    const req = await request(2);
    const png = await renderer.render(req);
    for (const cell of req.layout.cells) {
      const box = toPx(cell.photo, req.layout);
      const [r, g, b] = await pixelAt(
        png,
        box.left + Math.floor(box.width / 2),
        box.top + Math.floor(box.height / 2),
      );
      expect([r, g, b]).toEqual([220, 30, 30]);
    }
  });

  it('dois renders do mesmo pedido são idênticos byte a byte', async () => {
    const req = await request(5);
    const a = await renderer.render(req);
    const b = await renderer.render(req);
    expect(a.equals(b)).toBe(true);
  });

  itFont(
    'nome e preço são desenhados por código (pixels claros sobre o fundo escuro)',
    async () => {
      const req = await request(1);
      const withText = await renderer.render(req);
      const noText = await renderer.render({
        ...req,
        items: [{ ...req.items[0], name: ' ', price: '1' }],
      });
      expect(withText.equals(noText)).toBe(false);
      const price = toPx(req.layout.cells[0].price, req.layout);
      const { data } = await sharp(withText)
        .extract(price)
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      const light = data.filter((v) => v > 200).length;
      expect(light).toBeGreaterThan(200);
    },
  );

  it('nome com caracteres de marcação não quebra o SVG', async () => {
    const req = await request(1);
    const png = await renderer.render({
      ...req,
      items: [{ ...req.items[0], name: 'Tom & Jerry <b>"x"</b>' }],
    });
    expect((await sharp(png).metadata()).width).toBe(1080);
  });

  it('nome com caractere de controle não quebra o render (R1, defesa)', async () => {
    const req = await request(1);
    const png = await renderer.render({
      ...req,
      items: [{ ...req.items[0], name: 'Arroz \u0007 Tio', unit: 'k\u0000g' }],
    });
    expect((await sharp(png).metadata()).width).toBe(1080);
  });

  it('foto que não é imagem raster → SPOT_GENERATED_ART_IMAGE_UNREADABLE com o itemIndex', async () => {
    const req = await request(2);
    req.items[1].photo = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>');
    const err = (await renderer.render(req).catch((e) => e)) as SpotRuleError;
    expect(err).toBeInstanceOf(SpotRuleError);
    expect(err.code).toBe('SPOT_GENERATED_ART_IMAGE_UNREADABLE');
    expect(err.details).toEqual({ itemIndex: 1, target: 'item' });
  });

  it('logo é encaixado na faixa quando a peça tem logo', async () => {
    const withLogo = layoutSpotPiece({
      format: '4:5',
      itemCount: 1,
      hasLogo: true,
      layoutVersion: 1,
    });
    const req = {
      ...(await request(1)),
      layout: withLogo,
      logo: await solid({ r: 0, g: 200, b: 0 }, 100, 100),
    };
    const png = await renderer.render(req);
    const box = toPx(withLogo.logo, withLogo);
    expect(await pixelAt(png, box.left + box.width / 2, box.top + box.height / 2)).toEqual([
      0, 200, 0,
    ]);
  });
});

describe('SharpSpotPieceRenderer: tempo-limite e semáforo (R7)', () => {
  afterEach(() => jest.useRealTimers());
  const req = {} as never;
  const timeoutError = { code: 'RENDER_UNAVAILABLE', details: { reason: 'timeout' } };

  function setup() {
    jest.useFakeTimers();
    const renderer = new SharpSpotPieceRenderer();
    const draw = jest.spyOn(renderer as any, 'draw') as jest.SpyInstance<Promise<Buffer>>;
    return { renderer, draw };
  }

  it('estouro libera a vaga: o render seguinte roda (a fila não herda o travamento)', async () => {
    const { renderer, draw } = setup();
    draw.mockImplementationOnce(() => new Promise<Buffer>(() => undefined));
    draw.mockImplementationOnce(() => new Promise<Buffer>(() => undefined));
    const hung = [1, 2].map(() => renderer.render(req).catch((e) => e));
    await jest.advanceTimersByTimeAsync(SPOT_PIECE_RENDER_TIMEOUT_MS + 1);
    for (const result of await Promise.all(hung)) expect(result).toMatchObject(timeoutError);
    draw.mockResolvedValueOnce(Buffer.from('ok'));
    await expect(renderer.render(req)).resolves.toEqual(Buffer.from('ok'));
  });
});
