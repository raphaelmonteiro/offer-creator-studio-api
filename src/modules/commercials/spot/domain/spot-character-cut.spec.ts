import {
  cutFigureRaw,
  cutLineTouchOf,
  cutRowCount,
  engineFigureOf,
  pieceEdgeCutOf,
  RawFigure,
} from './spot-character-cut';
import {
  composeBlock,
  composeDescriptorFixture,
  COMPOSE_IDS,
} from './spot-compose-descriptor.testutil';
import { figureWithNeck } from './spot-character-mask.testutil';
import type { SpotComposeRect } from './spot-compose-descriptor';

/** A figura de 600 × 1000 do teste em RGBA: cor distinta por linha, para ver de onde cada linha veio. */
function rawFigure(mask = figureWithNeck({ neckFrom: 201, neckRows: 40 })): RawFigure {
  const data = new Uint8Array(mask.width * mask.height * 4);
  for (let i = 0; i < mask.data.length; i += 1) {
    const row = Math.floor(i / mask.width);
    data.set([row % 251, i % 251, 7, mask.data[i]], i * 4);
  }
  return { data, width: mask.width, height: mask.height };
}

const rowOf = (figure: RawFigure, y: number, from: number, width: number) =>
  Buffer.from(
    figure.data.subarray((y * figure.width + from) * 4, (y * figure.width + from + width) * 4),
  );

describe('cutFigureRaw', () => {
  it('busto de 1000 px em 0,44: 440 linhas, a largura da silhueta nelas, e a última linha é a do corte', () => {
    const figure = rawFigure();
    const cut = cutFigureRaw(figure, 0.44);
    expect([cut.width, cut.height]).toEqual([560, 440]);
    expect(rowOf(cut, 0, 0, 560).equals(rowOf(figure, 0, 20, 560))).toBe(true);
    expect(rowOf(cut, 439, 0, 560).equals(rowOf(figure, 439, 20, 560))).toBe(true);
    expect(cut.data).toHaveLength(560 * 440 * 4);
  });

  it('apara à silhueta das linhas do corte: acima do corpo a figura é só a cabeça', () => {
    const cut = cutFigureRaw(rawFigure(), 0.1);
    expect([cut.width, cut.height]).toEqual([360, 100]);
    expect(rowOf(cut, 50, 0, 360).equals(rowOf(rawFigure(), 50, 120, 360))).toBe(true);
  });

  it('o mesmo corte duas vezes dá os mesmos bytes, e a figura de entrada não muda', () => {
    const figure = rawFigure();
    const before = Buffer.from(figure.data);
    const first = cutFigureRaw(figure, 0.44);
    const second = cutFigureRaw(figure, 0.44);
    expect(Buffer.from(first.data).equals(Buffer.from(second.data))).toBe(true);
    expect(Buffer.from(figure.data).equals(before)).toBe(true);
  });

  it('a linha em 1 devolve a figura inteira, e a altura nunca passa da figura nem fica abaixo de uma linha', () => {
    const figure = rawFigure();
    expect(cutRowCount(1000, 0.44)).toBe(440);
    expect(cutRowCount(1000, 0.4449)).toBe(445);
    expect(cutRowCount(1000, 0.0001)).toBe(1);
    expect(cutRowCount(1000, 1.5)).toBe(1000);
    const whole = cutFigureRaw(figure, 1);
    expect([whole.width, whole.height]).toEqual([560, 1000]);
  });
});

describe('engineFigureOf', () => {
  const figure = rawFigure();

  it('inteiro e cortado na borda: a figura inteira em cache, a mesma, pixel a pixel', () => {
    expect(engineFigureOf(figure, 'full', null)).toBe(figure);
    expect(engineFigureOf(figure, 'edge_cut', null)).toBe(figure);
    expect(engineFigureOf(figure, 'edge_cut', 0.44)).toBe(figure);
  });

  it('busto e meio corpo: a figura cortada na linha do bloco', () => {
    expect(engineFigureOf(figure, 'bust', 0.44).height).toBe(440);
    expect(engineFigureOf(figure, 'half_body', 0.7).height).toBe(700);
  });

  it('busto sem linha do corte não tem figura do motor', () => {
    expect(() => engineFigureOf(figure, 'bust', null)).toThrow('cut.ratio');
  });
});

describe('pieceEdgeCutOf (D-1)', () => {
  const rect = (x: number, y: number, w = 0.2, h = 0.2): SpotComposeRect => ({ x, y, w, h });

  it('todo dentro da peça não é cortado na borda', () => {
    expect(pieceEdgeCutOf(rect(0.4, 0.4))).toBeNull();
    expect(pieceEdgeCutOf(rect(0, 0.8, 1, 0.2))).toBeNull();
  });

  it('passar até 1 % (EDGE_TOUCH) ainda é dentro; passar de 1 % é a borda que corta', () => {
    expect(pieceEdgeCutOf(rect(0.4, 0.81))).toBeNull();
    expect(pieceEdgeCutOf(rect(0.4, 0.811))).toBe('bottom');
    expect(pieceEdgeCutOf(rect(0.4, -0.011))).toBe('top');
    expect(pieceEdgeCutOf(rect(-0.011, 0.4))).toBe('left');
    expect(pieceEdgeCutOf(rect(0.811, 0.4))).toBe('right');
  });

  it('o Fazendeiro de 18 % no rodapé levado a 0,874 (30 % para fora) é cortado embaixo', () => {
    expect(pieceEdgeCutOf(rect(0.05, 0.874, 0.17, 0.18))).toBe('bottom');
  });

  it('com mais de uma borda vale a que passa mais, e no empate a de baixo, depois cima, esquerda, direita', () => {
    expect(pieceEdgeCutOf(rect(-0.05, 0.9))).toBe('bottom');
    expect(pieceEdgeCutOf(rect(-0.3, 0.9))).toBe('left');
    expect(pieceEdgeCutOf(rect(-0.05, -0.05))).toBe('top');
    expect(pieceEdgeCutOf(rect(0.85, -0.05, 0.2, 0.2))).toBe('top');
    expect(pieceEdgeCutOf(rect(-0.05, 0.4, 1.1, 0.2))).toBe('left');
    expect(pieceEdgeCutOf(rect(0.5, 0.4, 0.6, 0.2))).toBe('right');
  });
});

describe('cutLineTouchOf (D-4)', () => {
  const touchOf = (
    rect: SpotComposeRect,
    tweak?: (d: ReturnType<typeof composeDescriptorFixture>) => void,
  ) => {
    const descriptor = composeDescriptorFixture();
    const character = composeBlock(descriptor, 'character');
    character.framing = 'bust';
    character.rect = rect;
    tweak?.(descriptor);
    return cutLineTouchOf(descriptor, character);
  };
  // linha em y + h; cards (offers) de 0,14 a 0,76; topo de 0 a 0,12; rodapé de 0,8 a 1
  const bust = (line: number, x = 0.1, w = 0.5): SpotComposeRect => ({
    x,
    y: line - 0.26,
    w,
    h: 0.26,
  });

  it('na borda de baixo dos cards: block_edge do bloco, borda de baixo', () => {
    expect(touchOf(bust(0.76))).toEqual({
      kind: 'block_edge',
      edge: 'bottom',
      blockId: COMPOSE_IDS.offers,
    });
  });

  it('na borda de cima do rodapé e na do topo', () => {
    expect(touchOf(bust(0.8))).toEqual({
      kind: 'block_edge',
      edge: 'top',
      blockId: COMPOSE_IDS.footer,
    });
    expect(touchOf(bust(0.12))).toEqual({
      kind: 'block_edge',
      edge: 'bottom',
      blockId: COMPOSE_IDS.header,
    });
  });

  it('na borda de cima dos cards', () => {
    expect(touchOf(bust(0.14))).toEqual({
      kind: 'block_edge',
      edge: 'top',
      blockId: COMPOSE_IDS.offers,
    });
  });

  it('na borda de baixo da peça: piece_edge, e no empate com a borda de baixo do rodapé vale a da peça', () => {
    expect(touchOf(bust(1))).toEqual({ kind: 'piece_edge', edge: 'bottom' });
  });

  it('a até 1 % encosta; a mais de 1 % está solta', () => {
    expect(touchOf(bust(0.77))).toEqual({
      kind: 'block_edge',
      edge: 'bottom',
      blockId: COMPOSE_IDS.offers,
    });
    expect(touchOf(bust(0.75))).toEqual({
      kind: 'block_edge',
      edge: 'bottom',
      blockId: COMPOSE_IDS.offers,
    });
    expect(touchOf(bust(0.771))).toBeNull();
    expect(touchOf(bust(0.5))).toBeNull();
  });

  it('a borda mais perto vence quando duas ficam a até 1 %', () => {
    const near = (line: number) =>
      touchOf(bust(line), (d) => {
        const footer = composeBlock(d, 'footer');
        footer.rect = { ...footer.rect, y: 0.765 };
      });
    expect(near(0.764)).toEqual({ kind: 'block_edge', edge: 'top', blockId: COMPOSE_IDS.footer });
    expect(near(0.761)).toEqual({
      kind: 'block_edge',
      edge: 'bottom',
      blockId: COMPOSE_IDS.offers,
    });
  });

  it('só conta o bloco que a linha cruza na horizontal', () => {
    const card = (d: ReturnType<typeof composeDescriptorFixture>) => {
      const offers = composeBlock(d, 'offers');
      offers.rect = { x: 0.7, y: 0.14, w: 0.25, h: 0.62 };
    };
    expect(touchOf(bust(0.76, 0.1, 0.5), card)).toBeNull();
    expect(touchOf(bust(0.76, 0.1, 0.61), card)).toEqual({
      kind: 'block_edge',
      edge: 'bottom',
      blockId: COMPOSE_IDS.offers,
    });
    expect(touchOf(bust(0.76, 0.1, 0.6), card)).toBeNull();
  });

  it('bloco escondido não conta, e o fundo e o próprio personagem nunca contam', () => {
    expect(
      touchOf(bust(0.76), (d) => {
        composeBlock(d, 'offers').visible = false;
      }),
    ).toBeNull();
    expect(touchOf(bust(0.5), () => undefined)).toBeNull();
  });
});
