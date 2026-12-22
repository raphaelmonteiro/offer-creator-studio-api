import { promises as fs } from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as sharp from 'sharp';
import { jpegOf, pngOf, textBytes } from './image-fixtures.testutil';
import { productBoxOf, ProductBox } from './product-box';
import { productPhoto } from './product-photo.testutil';

/** Os cenários de "Caixa do produto na foto" (change 71), com fotos geradas aqui mesmo. */

const WHOLE = { x: 0, y: 0, w: 1, h: 1 };
/** A lata do cenário: entre 300 e 700 px na largura e entre 200 e 800 px na altura, numa foto de 1000 × 1000. */
const CAN = { left: 300, top: 200, width: 400, height: 600 };
const CAN_BOX = { x: 0.292, y: 0.188, w: 0.416, h: 0.624 };

function expectBox(found: ProductBox | null, expected: typeof CAN_BOX): void {
  for (const axis of ['x', 'y', 'w', 'h'] as const) {
    expect(Math.abs((found as ProductBox).box[axis] - expected[axis])).toBeLessThanOrEqual(0.002);
  }
}

describe('productBoxOf', () => {
  it('lata com margem branca: a caixa do produto com 2% de folga, fundo plain', async () => {
    const found = await productBoxOf(await productPhoto({ product: CAN }));

    expect(found).toEqual({ box: CAN_BOX, background: 'plain' });
  });

  it('a mesma lata com o fundo removido: a mesma caixa, fundo transparent', async () => {
    const found = await productBoxOf(await productPhoto({ product: CAN, ground: 'transparent' }));

    expect(found).toEqual({ box: CAN_BOX, background: 'transparent' });
  });

  it('foto de cena (tábua que ocupa a foto inteira): o arquivo inteiro, fundo scene', async () => {
    const found = await productBoxOf(await productPhoto({ product: CAN, ground: '#8a5a2b' }));

    expect(found).toEqual({ box: WHOLE, background: 'scene' });
  });

  it('fundo claro que não é liso (metade branca, metade cinza): vale como cena', async () => {
    const halfGrey = await sharp({
      create: { width: 500, height: 1000, channels: 3, background: '#b4b4b4' },
    })
      .png()
      .toBuffer();
    const photo = await sharp({
      create: { width: 1000, height: 1000, channels: 3, background: '#ffffff' },
    })
      .composite([{ input: halfGrey, left: 500, top: 0 }])
      .png()
      .toBuffer();

    expect(await productBoxOf(photo)).toEqual({ box: WHOLE, background: 'scene' });
  });

  it('foto toda branca: o arquivo inteiro, sem erro', async () => {
    expect(await productBoxOf(await productPhoto({}))).toEqual({
      box: WHOLE,
      background: 'plain',
    });
  });

  it('foto toda transparente: o arquivo inteiro, sem erro', async () => {
    expect(await productBoxOf(await productPhoto({ ground: 'transparent' }))).toEqual({
      box: WHOLE,
      background: 'transparent',
    });
  });

  it('garrafa tocando o topo e o pé: a altura vai de 0 a 1 e a folga não passa da borda', async () => {
    const bottle = { left: 400, top: 0, width: 200, height: 1000 };

    const found = await productBoxOf(await productPhoto({ product: bottle }));

    expect(found).toEqual({ box: { x: 0.396, y: 0, w: 0.208, h: 1 }, background: 'plain' });
  });

  it('JPEG de celular deitado com a marca de orientação: a caixa vale para a foto em pé', async () => {
    // Gravada 1000 × 600; a orientação 6 a mostra 600 × 1000, girada 90 graus no sentido horário.
    const lying = await productPhoto({
      width: 1000,
      height: 600,
      product: { left: 100, top: 200, width: 300, height: 200 },
    });
    const rotated = await sharp(lying)
      .jpeg({ quality: 100, chromaSubsampling: '4:4:4' })
      .withMetadata({ orientation: 6 })
      .toBuffer();

    const found = await productBoxOf(rotated);

    // Em pé: x de 200 a 400 (de 600) e y de 100 a 400 (de 1000), mais a folga.
    expectBox(found, { x: 0.3267, y: 0.094, w: 0.3466, h: 0.312 });
  });

  it('foto maior que o lado da medida: a caixa sai nas mesmas frações', async () => {
    const photo = await productPhoto({
      width: 3000,
      height: 300,
      product: { left: 900, top: 60, width: 1200, height: 180 },
    });

    expectBox(await productBoxOf(photo), CAN_BOX);
  });

  it('lê do disco pelo caminho do arquivo', async () => {
    const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'product-box-'));
    const file = path.join(folder, 'foto.jpg');
    try {
      await fs.writeFile(file, await jpegOf(40, 20));

      expect(await productBoxOf(file)).toEqual({ box: WHOLE, background: 'scene' });
    } finally {
      await fs.rm(folder, { recursive: true, force: true });
    }
  });

  it.each([
    ['texto no lugar da imagem', async () => textBytes('<html></html>')],
    ['arquivo que não existe', async () => '/nao/existe/foto.png'],
    ['imagem acima do teto de pixels', () => pngOf(7000, 6000)],
  ])('%s: null, sem lançar', async (_name, input) => {
    expect(await productBoxOf(await input())).toBeNull();
  });
});
