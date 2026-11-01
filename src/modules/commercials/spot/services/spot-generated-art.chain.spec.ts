import * as sharp from 'sharp';
import { buildSpotMockArgs } from '../domain/spot-canvas-mock-graph';
import { buildSpotCanvasProps } from '../domain/spot-canvas-props';
import { SpotDocument } from '../domain/spot-document';
import { buildSpotDocument } from '../domain/spot-document.builder';
import { SpotEngineCapability } from '../domain/spot-engines';
import { layoutOfDescriptor } from '../domain/spot-piece-coverage';
import { SpotPieceDescriptor } from '../domain/spot-piece-descriptor';
import { toPx } from './spot-piece-svg';
import { SharpSpotPieceRenderer } from './spot-piece-sharp.renderer';
import { SpotCharacterCutoutService } from './spot-character-cutout.service';
import { SpotClipInputsService } from './spot-clip-inputs.service';
import { SpotCreateSourceService } from './spot-create-source.service';
import { SpotModelFacingService } from './spot-model-facing.service';

/**
 * Cadeia da peça montada até o vídeo (D63), com sharp real e tudo o mais falso (sem rede, sem API
 * paga): peça desenhada → asset → fonte da criação → documento → entrada do motor (janela + corpo
 * da vista mestre) → props e grafo do vídeo mock. O pixel a pixel do ffmpeg é do spot-canvas-mock-graph.
 */
const BG = [0x1f, 0x4e, 0x79];
const G = ['22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333'];

const solid = (w: number, h: number, rgb: number[]) =>
  sharp({
    create: { width: w, height: h, channels: 3, background: { r: rgb[0], g: rgb[1], b: rgb[2] } },
  })
    .png()
    .toBuffer();

/** Vista mestre: personagem vermelho inteiro sobre cinza liso, sem tocar topo nem laterais. */
async function masterView(): Promise<Buffer> {
  const body = await solid(240, 560, [200, 30, 30]);
  return sharp({ create: { width: 600, height: 900, channels: 3, background: '#d8d8d8' } })
    .composite([{ input: body, left: 180, top: 160 }])
    .png()
    .toBuffer();
}

async function pieceArt(descriptor: SpotPieceDescriptor, photo: Buffer): Promise<Buffer> {
  return new SharpSpotPieceRenderer().render({
    layout: layoutOfDescriptor(descriptor),
    color: descriptor.background.color,
    logo: null,
    items: descriptor.items.map((i) => ({ name: i.name, price: i.price, unit: i.unit, photo })),
  });
}

describe('peça montada → entrada do motor → vídeo (provedor falso)', () => {
  const piece: SpotPieceDescriptor = {
    layoutVersion: 1,
    background: { type: 'solid', color: '#1F4E79' },
    format: '4:5',
    client: null,
    items: G.map((id, i) => ({
      galleryImageId: id,
      imageUrl: `/uploads/gallery/${i}.png`,
      name: `Arroz ${i + 1}`,
      price: '24,90',
      unit: i === 0 ? 'kg' : null,
    })),
  };

  async function setup() {
    const files = new Map<string, Buffer>([
      ['/uploads/art.png', await pieceArt(piece, await solid(300, 300, [220, 180, 40]))],
      ['/uploads/mv.png', await masterView()],
      ['/uploads/audio.mp3', Buffer.from('mp3')],
    ]);
    const assets: Record<string, { id: string; fileUrl: string }> = {
      art: { id: 'art', fileUrl: '/uploads/art.png' },
      mv: { id: 'mv', fileUrl: '/uploads/mv.png' },
      audio: { id: 'audio', fileUrl: '/uploads/audio.mp3' },
    };
    const dataSource = {
      getRepository: () => ({ findOneBy: async ({ id }: { id: string }) => assets[id] }),
    };
    const storage = { readUploadsFile: async (url: string) => files.get(url) ?? null };
    const art = {
      findOwned: async () => ({ id: 'art', contentHash: 'h', metadata: { piece } }),
    };
    const source = await new SpotCreateSourceService(
      art as never,
      {} as never,
      {} as never,
      {} as never,
    ).resolve('u1', { generatedArt: { assetId: 'art' } } as never);
    const document: SpotDocument = buildSpotDocument({
      art: source.art,
      character: {
        kitId: 'k',
        bibleVersion: 1,
        bibleVersionId: 'b',
        masterViewAssetId: 'mv',
        voiceId: 'v',
        voiceDelivery: null,
        lexicon: [],
        subject: 's',
        origin: 'mascot',
      },
      tier: 'economico',
      mode: source.mode,
      contextSource: source.contextSource,
      products: source.products,
      offerBeats: source.offerBeats,
      coverage: source.coverage,
      region: source.region,
      preset: 'apresenta',
    });
    const inputs = new SpotClipInputsService(
      dataSource as never,
      storage as never,
      new SpotModelFacingService(),
      { assertNoLegibleText: jest.fn() } as never,
      new SpotCharacterCutoutService(dataSource as never, storage as never),
    );
    return { document, inputs, files };
  }

  it('o motor recebe a janela com o corpo da vista mestre e nada da grade', async () => {
    const { document, inputs } = await setup();
    const round = await inputs.build({
      userId: 'u1',
      spotId: 's',
      versionId: 'v',
      document,
      compiled: { audioAssetId: 'audio' } as never,
      engine: { aspectRatios: ['1:1', '9:16', '16:9'] } as SpotEngineCapability,
    });
    const { data, info } = await sharp(round.image.data)
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    let body = 0;
    let other = 0;
    for (let i = 0; i < data.length; i += 3) {
      const isBg = data[i] === BG[0] && data[i + 1] === BG[1] && data[i + 2] === BG[2];
      const isBody = data[i] > 150 && data[i + 1] < 90 && data[i + 2] < 90;
      if (isBody) body += 1;
      else if (!isBg) other += 1;
    }
    expect(body).toBeGreaterThan((info.width * info.height) / 20);
    // só o corpo (com a borda suavizada) foge da cor de fundo: foto, nome e preço da grade não entram
    expect(other).toBeLessThan(body / 5);
    expect(round.aspectRatio).not.toBeNull();
  });

  it('props do vídeo: nenhuma camada por código sobre a arte; o clipe só cobre a janela', async () => {
    const { document } = await setup();
    const props = buildSpotCanvasProps({
      document,
      compiled: {
        totalMs: 20_000,
        highlights: [
          {
            coverageRegionIds: [document.coverage.regions[0].id],
            fromMs: 1000,
            toMs: 3000,
          } as never,
        ],
      },
      urls: { art: 'http://x/art.png', clip: 'http://x/c.mp4', audio: 'http://x/a.mp3' },
    });
    expect(props.layers.every((l) => l.source === 'art_pixels')).toBe(
      false || props.layers.length === 0,
    );
    expect(props.layers).toHaveLength(0);
    const win = toPx(document.region, { widthPx: props.width, heightPx: props.height });
    const near = (x: number, y: number) => Math.abs(x - y) <= 1;
    expect(near(props.clip.region.x, win.left) && near(props.clip.region.y, win.top)).toBe(true);
    expect(near(props.clip.region.w, win.width) && near(props.clip.region.h, win.height)).toBe(
      true,
    );
    expect(props.highlights).toHaveLength(1);
    const mock = buildSpotMockArgs(
      props,
      { art: '/a.png', clip: '/c.mp4', audio: '/a.mp3' },
      '/out.mp4',
    );
    expect(mock.args.length).toBeGreaterThan(10);
  });

  it('vista mestre com fundo que não é liso → SPOT_CHARACTER_CUTOUT_FAILED', async () => {
    const { inputs, files, document } = await setup();
    const stripe = await solid(30, 900, [10, 200, 10]);
    const stripes = Array.from({ length: 10 }, (_, i) => ({ input: stripe, left: i * 60, top: 0 }));
    const noisy = await sharp({
      create: { width: 600, height: 900, channels: 3, background: '#d8d8d8' },
    })
      .composite(stripes)
      .png()
      .toBuffer();
    files.set('/uploads/mv.png', noisy);
    await expect(
      inputs.build({
        userId: 'u1',
        spotId: 's',
        versionId: 'v',
        document,
        compiled: { audioAssetId: 'audio' } as never,
        engine: { aspectRatios: null } as SpotEngineCapability,
      }),
    ).rejects.toMatchObject({ code: 'SPOT_CHARACTER_CUTOUT_FAILED' });
  });
});
