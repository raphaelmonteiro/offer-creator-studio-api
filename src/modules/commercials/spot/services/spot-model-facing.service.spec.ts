import * as sharp from 'sharp';
import { SpotDocument } from '../domain/spot-document';
import { SpotModelFacingService } from './spot-model-facing.service';

const W = 400;
const H = 500;
const BG = { r: 40, g: 90, b: 200 };

/** Arte azul lisa com um "bloco de texto" branco (preço) e um "personagem" vermelho no canto. */
async function makeArt(): Promise<Buffer> {
  const price = await sharp({
    create: { width: 120, height: 40, channels: 3, background: '#ffffff' },
  })
    .png()
    .toBuffer();
  const hero = await sharp({
    create: { width: 100, height: 100, channels: 3, background: '#cc0000' },
  })
    .png()
    .toBuffer();
  return sharp({ create: { width: W, height: H, channels: 3, background: BG } })
    .composite([
      { input: price, left: 200, top: 300 },
      { input: hero, left: 10, top: 10 },
    ])
    .png()
    .toBuffer();
}

const doc = (over: Partial<SpotDocument> = {}) =>
  ({
    art: { widthPx: W, heightPx: H },
    mode: 'over_art',
    contextSource: 'art_as_is',
    region: { x: 0, y: 0, w: 0.5, h: 0.4 },
    coverage: {
      status: 'confirmed',
      source: 'operator',
      regions: [
        {
          id: 'p',
          kind: 'price',
          box: { x: 0.5, y: 0.6, w: 0.3, h: 0.08 },
          offerBeatId: null,
          layer: { source: 'art_pixels' },
        },
      ],
    },
    ...over,
  }) as unknown as SpotDocument;

const pixel = async (png: Buffer, x: number, y: number) => {
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
  const at = (y * info.width + x) * info.channels;
  return [data[at], data[at + 1], data[at + 2]];
};

describe('SpotModelFacingService', () => {
  const service = new SpotModelFacingService();

  it('over_art: o motor vê só o recorte da região (sem o bloco de preço), estendido à razão do motor', async () => {
    const result = await service.build({
      art: await makeArt(),
      document: doc(),
      aspectRatios: ['1:1', '4:3'],
    });
    const meta = await sharp(result.image).metadata();
    // região 200×200 → razão mais próxima 1:1: sem extensão
    expect([meta.width, meta.height]).toEqual([200, 200]);
    expect(result.aspectRatio).toBe('1:1');
    expect(await pixel(result.image, 50, 50)).toEqual([204, 0, 0]); // o personagem da arte, como está
    expect(await pixel(result.image, 150, 150)).toEqual([40, 90, 200]);
    expect(result.maskedBoxes).toEqual([]);
  });

  it('over_art estende com a cor mediana da borda, nunca com pixels da arte vizinha', async () => {
    const result = await service.build({
      art: await makeArt(),
      document: doc({ region: { x: 0, y: 0, w: 0.5, h: 0.2 } } as never),
      aspectRatios: ['1:1'],
    });
    const meta = await sharp(result.image).metadata();
    expect([meta.width, meta.height]).toEqual([200, 200]);
    expect(await pixel(result.image, 100, 195)).toEqual([40, 90, 200]);
  });

  it('full_frame: todo bloco coberto (+4 px) vira cor lisa e o resto é a arte inteira', async () => {
    const result = await service.build({
      art: await makeArt(),
      document: doc({ mode: 'full_frame' } as never),
      aspectRatios: null,
    });
    expect(result.maskedBoxes).toHaveLength(1);
    expect(result.aspectRatio).toBeNull();
    expect(await pixel(result.image, 250, 310)).toEqual([40, 90, 200]); // onde estava o preço branco
    expect(await pixel(result.image, 50, 50)).toEqual([204, 0, 0]);
    expect(await pixel(result.image, 5, 495)).toEqual([40, 90, 200]);
  });

  it('composite sem recorte do personagem é recusado (nada é improvisado)', async () => {
    await expect(
      service.build({
        art: await makeArt(),
        document: doc({ contextSource: 'composite' } as never),
        aspectRatios: null,
      }),
    ).rejects.toMatchObject({ code: 'SPOT_CHARACTER_CUTOUT_FAILED' });
  });
});
