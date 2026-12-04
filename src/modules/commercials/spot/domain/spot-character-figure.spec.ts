import {
  analyzeFigure,
  bandsOf,
  cutMinRatioOf,
  defaultCutRatios,
  neckRowOf,
  rowSpansOf,
  SPOT_CHARACTER_BANDS,
} from './spot-character-figure';
import { centered, figureWithNeck, maskOfSpans } from './spot-character-mask.testutil';
import { alphaMaskOf } from './spot-character-mask';
import { seedFigureMask } from './spot-character-seed-figure.testutil';

describe('analyzeFigure', () => {
  it('Fazendeiro: pescoço em 0,22, rosto, busto em 0,44 e meio corpo em 0,70', () => {
    const figure = analyzeFigure(figureWithNeck({ neckFrom: 201, neckRows: 40 }));
    expect(figure.neckRatio).toBe(0.22);
    expect(figure.face).toEqual({ x: 0.2, y: 0, w: 0.6, h: 0.22 });
    expect(figure.defaults).toEqual({ bust: 0.44, halfBody: 0.7 });
    expect(figure.cutRange).toEqual({ min: 0.25, max: 0.95 });
    expect([figure.width, figure.height]).toEqual([600, 1000]);
  });

  it('cabeção: pescoço em 0,42, busto no limite de 0,6 e meio corpo no de 0,85', () => {
    const figure = analyzeFigure(
      figureWithNeck({ neckFrom: 401, neckRows: 40, headWide: 500, neckWide: 150, bodyWide: 300 }),
    );
    expect(figure.neckRatio).toBe(0.42);
    expect(figure.defaults).toEqual({ bust: 0.6, halfBody: 0.85 });
    expect(figure.cutRange.min).toBe(0.45);
  });

  it('sem pescoço, o pescoço fica em 25 %, o busto em 0,5 e o meio corpo em 0,8', () => {
    const figure = analyzeFigure(maskOfSpans(600, centered(600, 300, 1000)));
    expect(figure.neckRatio).toBe(0.25);
    expect(figure.defaults).toEqual({ bust: 0.5, halfBody: 0.8 });
    expect(figure.face).toEqual({ x: 0.25, y: 0, w: 0.5, h: 0.25 });
    expect(figure.cutRange.min).toBe(0.28);
  });

  it('a linha mais estreita com mais de 85 % da largura mediana não é pescoço', () => {
    const shallow = figureWithNeck({
      neckFrom: 300,
      neckRows: 40,
      headWide: 300,
      neckWide: 270,
      bodyWide: 300,
    });
    expect(analyzeFigure(shallow).neckRatio).toBe(0.25);
    const deep = figureWithNeck({
      neckFrom: 300,
      neckRows: 40,
      headWide: 300,
      neckWide: 240,
      bodyWide: 300,
    });
    expect(analyzeFigure(deep).neckRatio).toBe(0.319);
  });

  it('PV-1: silhueta que só estreita dentro da faixa, sem mínimo próprio, não tem pescoço', () => {
    const spans = Array.from({ length: 1000 }, (_, y) => {
      const wide = 560 - Math.floor(y / 2);
      return [Math.floor((600 - wide) / 2), Math.floor((600 - wide) / 2) + wide] as [
        number,
        number,
      ];
    });
    expect(neckRowOf(spans)).toBeNull();
    expect(analyzeFigure(maskOfSpans(600, spans)).neckRatio).toBe(0.25);
  });

  it('a faixa de busca é de 12 % a 55 %: o estreito fora dela não conta', () => {
    const spans = [...centered(600, 100, 80), ...centered(600, 400, 920)];
    expect(neckRowOf(spans)).toBeNull();
  });

  it('as linhas vazias não entram na conta do pescoço nem das faixas', () => {
    const spans = [
      ...centered(600, 360, 200),
      null,
      ...centered(600, 120, 40),
      ...centered(600, 560, 759),
    ];
    expect(neckRowOf(spans)).toBe(220);
  });
});

describe('bandsOf', () => {
  const figure = analyzeFigure(figureWithNeck({ neckFrom: 201, neckRows: 40 }));

  it('traz 100 faixas, cada uma com a esquerda e a direita da silhueta em frações da largura', () => {
    expect(figure.bands).toHaveLength(SPOT_CHARACTER_BANDS);
    expect(figure.bands[0]).toEqual([0.2, 0.8]);
    expect(figure.bands[22]).toEqual([0.4, 0.6]);
    expect(figure.bands[50]).toEqual([0.0333, 0.9667]);
  });

  it('a faixa que cobre linhas largas e estreitas fica com a união (a faixa 20 pega a linha 200 da cabeça)', () => {
    expect(figure.bands[20]).toEqual([0.2, 0.8]);
  });

  it('faixa sem pixel é null', () => {
    const spans = [...centered(600, 100, 50), ...Array.from({ length: 50 }, () => null)];
    const bands = bandsOf(spans, 600);
    expect(bands[10]).not.toBeNull();
    expect(bands[80]).toBeNull();
  });

  it('figura de menos de 100 linhas ainda dá 100 faixas, cada uma com ao menos uma linha', () => {
    const bands = bandsOf(centered(600, 100, 40), 600);
    expect(bands).toHaveLength(100);
    expect(bands.every((band) => band !== null)).toBe(true);
  });
});

describe('rowSpansOf e defaultCutRatios', () => {
  it('lê a silhueta de cada linha pelo alfa acima de 16 (16 ainda é fundo)', () => {
    const mask = alphaMaskOf({
      data: Uint8Array.from([0, 0, 0, 16, 0, 0, 0, 17, 0, 0, 0, 255, 0, 0, 0, 0]),
      width: 4,
      height: 1,
    });
    expect(rowSpansOf(mask)).toEqual([[1, 3]]);
  });

  it('a linha mais alta que o corte aceita é o pescoço mais 0,03', () => {
    expect(cutMinRatioOf(0.22)).toBe(0.25);
    expect(cutMinRatioOf(0.3405)).toBe(0.3705);
  });

  it('o busto sobe até 0,6 e o meio corpo até 0,85, e não passam disso', () => {
    expect(defaultCutRatios(0.3)).toEqual({ bust: 0.6, halfBody: 0.85 });
    expect(defaultCutRatios(0.1)).toEqual({ bust: 0.2, halfBody: 0.32 });
  });
});

describe('as figuras da semente', () => {
  it('Dona Clara (fundo liso): o pescoço é a linha estreita onde a cabeça encontra o corpo', async () => {
    const figure = analyzeFigure(await seedFigureMask('plain'));
    expect([figure.width, figure.height]).toEqual([300, 790]);
    expect(figure.neckRatio).toBe(0.3405);
    expect(figure.cutRange).toEqual({ min: 0.3705, max: 0.95 });
    expect(figure.defaults).toEqual({ bust: 0.6, halfBody: 0.85 });
    expect(figure.face).toEqual({ x: 0, y: 0, w: 1, h: 0.3405 });
    expect(figure.bands).toHaveLength(100);
  });

  it('Cabeção: a cabeça passa de metade da figura e a silhueta só estreita na faixa, então o pescoço fica em 25 % (PV-1)', async () => {
    const figure = analyzeFigure(await seedFigureMask('bobblehead'));
    expect(figure.neckRatio).toBe(0.25);
    expect(figure.defaults).toEqual({ bust: 0.5, halfBody: 0.8 });
  });

  it('Seu Zé (fundo não liso) não chega a ter figura: o recorte recusa', async () => {
    await expect(seedFigureMask('textured')).rejects.toMatchObject({
      response: { code: 'BODY_TILE_BORDER_NOT_UNIFORM' },
    });
  });
});
