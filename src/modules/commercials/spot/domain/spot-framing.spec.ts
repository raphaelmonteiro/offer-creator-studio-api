import { judgeFraming, motionBox, regionFrameEdges } from './spot-framing';
import { estimateWindow, GrayImage, windowToPlacement } from './spot-window';

const W = 128;
const H = 112;

/** Textura determinística com bordas (blocos de brilho variado). */
function texture(): GrayImage {
  const data = new Uint8Array(W * H);
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const bx = Math.floor(x / 9);
      const by = Math.floor(y / 7);
      data[y * W + x] = (bx * 53 + by * 97 + ((bx * by) % 5) * 31) % 256;
    }
  }
  return { data, width: W, height: H };
}

/** Quadro que mostra a entrada ampliada `scale` vezes e deslocada (mesma convenção do estimador). */
function warp(ref: GrayImage, scale: number, txPx: number, tyPx: number): GrayImage {
  const data = new Uint8Array(W * H);
  const cx = (W - 1) / 2;
  const cy = (H - 1) / 2;
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const rx = Math.round(cx + (x - cx) / scale - txPx);
      const ry = Math.round(cy + (y - cy) / scale - tyPx);
      const inside = rx >= 0 && ry >= 0 && rx < W && ry < H;
      data[y * W + x] = inside ? ref.data[ry * W + rx] : 0;
    }
  }
  return { data, width: W, height: H };
}

describe('estimateWindow', () => {
  it('recupera a ampliação de ~2,5 % do OmniHuman e o deslocamento', () => {
    const ref = texture();
    const found = estimateWindow(ref, warp(ref, 1.025, 2, -2));
    expect(found.score).toBeGreaterThan(0.6);
    expect(found.scale).toBeGreaterThan(1.01);
    expect(found.scale).toBeLessThan(1.04);
    expect(Math.abs(found.tx * W - 2)).toBeLessThanOrEqual(2);
    expect(Math.abs(found.ty * H + 2)).toBeLessThanOrEqual(2);
  });

  it('clipe idêntico à entrada: escala 1 e pontuação alta', () => {
    const ref = texture();
    const found = estimateWindow(ref, ref);
    expect(found.scale).toBeCloseTo(1, 2);
    expect(found.score).toBeGreaterThan(0.95);
  });

  it('quadro sem relação com a entrada tem pontuação baixa', () => {
    const noise = new Uint8Array(W * H);
    let seed = 7;
    for (let i = 0; i < noise.length; i += 1) {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      noise[i] = seed % 256;
    }
    const found = estimateWindow(texture(), { data: noise, width: W, height: H });
    expect(found.score).toBeLessThan(0.6);
  });

  it('tamanhos diferentes são recusados', () => {
    const small = { data: new Uint8Array(4), width: 2, height: 2 };
    expect(() => estimateWindow(texture(), small)).toThrow(/tamanhos diferentes/);
  });
});

describe('windowToPlacement', () => {
  it('pontuação boa: devolve o conteúdo ao lugar (escala 1/s, deslocamento oposto, px da arte)', () => {
    const placement = windowToPlacement(
      { scale: 1.025, tx: 0.02, ty: -0.01, score: 0.9 },
      { w: 486, h: 459 },
      0.6,
    );
    expect(placement).toEqual({ scale: 0.976, dx: -10, dy: 5, score: 0.9, lowScore: false });
  });
  it('abaixo do limiar: ajuste uniforme "cobrir" sem deslocamento', () => {
    const placement = windowToPlacement(
      { scale: 1.05, tx: 0.1, ty: 0, score: 0.3 },
      { w: 400, h: 400 },
      0.6,
    );
    expect(placement).toMatchObject({ scale: 1, dx: 0, dy: 0, lowScore: true });
  });
});

/** Quadros com um retângulo claro que se move; caixa = união do movimento. */
function movingFrames(box: { x0: number; x1: number; y0: number; y1: number }): GrayImage[] {
  return [0, 1, 2, 3].map((k) => {
    const data = new Uint8Array(W * H).fill(40);
    const shift = k * 2;
    for (let y = box.y0; y <= box.y1; y += 1) {
      for (let x = box.x0 + shift; x <= box.x1 - 6 + shift; x += 1) data[y * W + x] = 230;
    }
    return { data, width: W, height: H };
  });
}

describe('motionBox e judgeFraming', () => {
  it('acha a caixa do movimento e ignora o fundo parado', () => {
    const box = motionBox(movingFrames({ x0: 40, x1: 90, y0: 30, y1: 80 }));
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThan(0.25);
    expect(box!.y).toBeGreaterThan(0.2);
    expect(box!.x + box!.w).toBeLessThan(0.8);
  });

  it('clipe parado devolve null', () => {
    const still = { data: new Uint8Array(W * H).fill(90), width: W, height: H };
    expect(motionBox([still, still, still])).toBeNull();
  });

  it('reprova movimento encostado numa borda da região que NÃO é a borda do quadro', () => {
    const region = { x: 0, y: 0.66, w: 0.45, h: 0.34 }; // esquerda e base coincidem com o quadro
    const edges = regionFrameEdges(region, false);
    expect(edges).toEqual({ left: true, bottom: true, top: false, right: false });
    const cropped = judgeFraming({
      bbox: { x: 0.3, y: 0, w: 0.4, h: 0.8 },
      edgesOnFrame: edges,
      score: 0.9,
      lowScore: false,
    });
    expect(cropped).toMatchObject({ ok: false, reason: 'CROPPED_EDGE', edges: ['top'] });
    expect(cropped.message).toMatch(/cortado na janela.*topo/);
  });

  it('encostar na borda que coincide com o quadro não reprova', () => {
    const edges = regionFrameEdges({ x: 0, y: 0.66, w: 0.45, h: 0.34 }, false);
    const ok = judgeFraming({
      bbox: { x: 0, y: 0.2, w: 0.6, h: 0.8 },
      edgesOnFrame: edges,
      score: 0.8,
      lowScore: false,
    });
    expect(ok.ok).toBe(true);
    expect(ok.reason).toBeUndefined();
  });

  it('quadro cheio: todas as bordas coincidem; alinhamento baixo vira aviso, não reprova', () => {
    const edges = regionFrameEdges({ x: 0.1, y: 0.1, w: 0.3, h: 0.3 }, true);
    const warn = judgeFraming({
      bbox: { x: 0, y: 0, w: 1, h: 1 },
      edgesOnFrame: edges,
      score: 0.2,
      lowScore: true,
    });
    expect(warn).toMatchObject({ ok: true, reason: 'LOW_ALIGN_SCORE' });
    expect(warn.message).toMatch(/alinhar/);
  });
});
