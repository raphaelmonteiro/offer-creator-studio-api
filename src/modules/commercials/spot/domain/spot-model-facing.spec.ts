import { SpotCoverageRegion } from './spot-document';
import {
  boxToPixels,
  coveredPixelBoxes,
  extendedCanvas,
  medianBorderColor,
  ratioOfLabel,
} from './spot-model-facing';

const art = { widthPx: 1000, heightPx: 1000 };
const region = (x: number, y: number, w: number, h: number): SpotCoverageRegion => ({
  id: 'r',
  kind: 'price',
  box: { x, y, w, h },
  offerBeatId: null,
  layer: { source: 'art_pixels' },
});

describe('geometria do model-facing', () => {
  it('fração → pixels, dentro da imagem', () => {
    expect(boxToPixels({ x: 0.1, y: 0.2, w: 0.5, h: 0.25 }, art)).toEqual({
      left: 100,
      top: 200,
      width: 500,
      height: 250,
    });
    expect(boxToPixels({ x: 0.9, y: 0.9, w: 0.5, h: 0.5 }, art)).toMatchObject({
      width: 100,
      height: 100,
    });
  });

  it('bloco coberto cresce 4 px de cada lado e nunca sai da arte', () => {
    const [box] = coveredPixelBoxes([region(0, 0.5, 0.2, 0.1)], art);
    expect(box).toEqual({ left: 0, top: 496, width: 204, height: 108 });
  });

  it('estende o recorte até a razão alvo, centralizado', () => {
    expect(extendedCanvas({ width: 400, height: 400 }, ratioOfLabel('4:3'))).toEqual({
      width: 534,
      height: 400,
      left: 67,
      top: 0,
    });
    expect(extendedCanvas({ width: 400, height: 400 }, ratioOfLabel('3:4'))).toMatchObject({
      width: 400,
      height: 534,
    });
    expect(extendedCanvas({ width: 400, height: 300 }, ratioOfLabel('4:3'))).toMatchObject({
      left: 0,
      top: 0,
    });
  });

  it('cor mediana da borda ignora ruído e do anel de fora de um bloco', () => {
    const width = 20;
    const data = Buffer.alloc(width * width * 3, 100);
    data[0] = 255; // um pixel de ruído na borda
    expect(medianBorderColor({ data, width, height: width, channels: 3 })).toEqual([100, 100, 100]);
    // miolo "texto" preto não entra no anel de fora
    for (let y = 8; y < 12; y++)
      for (let x = 8; x < 12; x++) data.fill(0, (y * width + x) * 3, (y * width + x) * 3 + 3);
    expect(
      medianBorderColor(
        { data, width, height: width, channels: 3 },
        { left: 8, top: 8, width: 4, height: 4 },
      ),
    ).toEqual([100, 100, 100]);
  });
});
