import { Injectable } from '@nestjs/common';
import * as sharp from 'sharp';
import { SpotRuleError } from '../domain/spot-errors';
import { SPOT_PIECE_FONT } from '../domain/spot-piece-text';
import { SpotPieceRenderer, SpotPieceRenderRequest } from './spot-piece-renderer';
import { buildTextOverlaySvg, PxRect, toPx } from './spot-piece-svg';

export const SPOT_PIECE_RENDER_CONCURRENCY = 2;
export const SPOT_PIECE_RENDER_TIMEOUT_MS = 20_000;
const MAX_INPUT_PIXELS = 40_000_000;
const RASTER_FORMATS = new Set(['png', 'jpeg', 'webp']);

type Target = { itemIndex?: number; target: 'item' | 'logo' };

const unreadable = (target: Target) =>
  new SpotRuleError(
    'SPOT_GENERATED_ART_IMAGE_UNREADABLE',
    target.target === 'logo'
      ? 'O logo do cliente não pôde ser lido. Troque o logo do cliente.'
      : `A foto do item ${(target.itemIndex ?? 0) + 1} não pôde ser lida. Escolha outra foto da galeria.`,
    { ...target },
  );

/** Foto/logo encaixados na caixa (`contain`, sem cortar), com EXIF aplicado; só png/jpeg/webp. */
async function fitInto(
  source: Buffer,
  rect: PxRect,
  target: Target,
): Promise<sharp.OverlayOptions> {
  try {
    const meta = await sharp(source, { limitInputPixels: MAX_INPUT_PIXELS }).metadata();
    if (!meta.format || !RASTER_FORMATS.has(meta.format)) throw new Error('formato');
    const input = await sharp(source, { limitInputPixels: MAX_INPUT_PIXELS })
      .rotate()
      .resize({
        width: rect.width,
        height: rect.height,
        fit: 'contain',
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      })
      .png()
      .toBuffer();
    return { input, left: rect.left, top: rect.top };
  } catch {
    throw unreadable(target);
  }
}

/** Semáforo em memória (no máximo N renders ao mesmo tempo por processo). */
class Gate {
  private active = 0;
  private readonly waiting: Array<() => void> = [];
  constructor(private readonly limit: number) {}

  /** Espera a vaga e devolve a liberação (idempotente: liberar duas vezes não abre duas vagas). */
  async acquire(): Promise<() => void> {
    if (this.active >= this.limit) await new Promise<void>((resolve) => this.waiting.push(resolve));
    this.active += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.active -= 1;
      this.waiting.shift()?.();
    };
  }
}

/** Implementação `sharp` + SVG (fonte DejaVu Sans Bold): determinística, sem rede, sem navegador. */
@Injectable()
export class SharpSpotPieceRenderer extends SpotPieceRenderer {
  private readonly gate = new Gate(SPOT_PIECE_RENDER_CONCURRENCY);

  /**
   * No tempo-limite o pedido é marcado como abandonado: se ainda está na fila, sai sem desenhar; se
   * já desenha, a vaga é liberada na hora (o trabalho do `sharp` termina sozinho, sem ninguém esperar).
   */
  async render(request: SpotPieceRenderRequest): Promise<Buffer> {
    let abandoned = false;
    let release: (() => void) | undefined;
    const work = (async () => {
      release = await this.gate.acquire();
      if (abandoned) {
        release();
        return Buffer.alloc(0);
      }
      try {
        return await this.draw(request);
      } finally {
        release();
      }
    })();
    work.catch(() => undefined);
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        abandoned = true;
        release?.();
        reject(
          new SpotRuleError(
            'RENDER_UNAVAILABLE',
            'A montagem da peça demorou demais. Tente de novo.',
            { reason: 'timeout' },
          ),
        );
      }, SPOT_PIECE_RENDER_TIMEOUT_MS);
    });
    try {
      return await Promise.race([work, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  private async draw(request: SpotPieceRenderRequest): Promise<Buffer> {
    const { layout } = request;
    const size = layout;
    const layers: sharp.OverlayOptions[] = [];
    for (let i = 0; i < request.items.length; i += 1) {
      const rect = toPx(layout.cells[i].photo, size);
      layers.push(await fitInto(request.items[i].photo, rect, { itemIndex: i, target: 'item' }));
    }
    if (request.logo && layout.logo) {
      layers.push(await fitInto(request.logo, toPx(layout.logo, size), { target: 'logo' }));
    }
    layers.push({
      input: buildTextOverlaySvg({
        size,
        color: request.color,
        items: request.items,
        cells: layout.cells,
      }),
      left: 0,
      top: 0,
    });
    return sharp({
      create: {
        width: layout.widthPx,
        height: layout.heightPx,
        channels: 3,
        background: request.color,
      },
    })
      .composite(layers)
      .png()
      .toBuffer();
  }

  isAvailable(): Promise<boolean> {
    return spotPieceFontAvailable();
  }
}

let availability: Promise<boolean> | null = null;

/** Autoverificação por processo, em cache: desenha "A" preto sobre branco 64×64; sem pixel escuro, sem fonte. */
export function spotPieceFontAvailable(): Promise<boolean> {
  availability ??= (async () => {
    try {
      const svg = Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#fff"/>` +
          `<text x="8" y="52" font-size="56" font-weight="700" font-family="${SPOT_PIECE_FONT}, sans-serif" fill="#000">A</text></svg>`,
      );
      const raw = await sharp(svg).greyscale().raw().toBuffer();
      return raw.some((value) => value < 100);
    } catch {
      return false;
    }
  })();
  return availability;
}
