import { logoColorsOf, type SpotLogoPixels } from './spot-logo-colors';

type Block = [hex: string | null, pixels: number];

/** Os pixels RGBA de um logo em blocos: cada bloco é uma cor com quantos pixels; `null` é transparente. */
function pixelsOf(...blocks: Block[]): SpotLogoPixels {
  const data: number[] = [];
  for (const [hex, count] of blocks) {
    const [r, g, b, a] = hex
      ? [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).concat(255)
      : [255, 255, 255, 0];
    for (let i = 0; i < count; i += 1) data.push(r, g, b, a);
  }
  return { data: Uint8Array.from(data) };
}

describe('logoColorsOf', () => {
  it('verde e vermelho: os dois hex exatos, da maior área para a menor', () => {
    expect(logoColorsOf(pixelsOf(['#D7261E', 1000], ['#166534', 2000], [null, 500]))).toEqual([
      { name: 'Verde do logo', color: '#166534' },
      { name: 'Vermelho do logo', color: '#D7261E' },
    ]);
  });

  it('só vermelho devolve uma cor', () => {
    expect(logoColorsOf(pixelsOf(['#D7261E', 3000]))).toEqual([
      { name: 'Vermelho do logo', color: '#D7261E' },
    ]);
  });

  it('só branco, quase branco ou transparente: nenhuma cor', () => {
    expect(logoColorsOf(pixelsOf(['#FFFFFF', 500], ['#F5F5F5', 500], [null, 500]))).toEqual([]);
    expect(logoColorsOf(pixelsOf([null, 1000]))).toEqual([]);
    expect(logoColorsOf({ data: new Uint8Array(0) })).toEqual([]);
  });

  it('o branco e o transparente não entram na conta dos 5 %: uma cor com 30 pixels de 4000 passa se o resto é só branco', () => {
    expect(logoColorsOf(pixelsOf(['#FFFFFF', 3970], ['#D7261E', 30]))).toEqual([
      { name: 'Vermelho do logo', color: '#D7261E' },
    ]);
  });

  it('dois verdes distantes, cada um com mais de 5 %, viram "Verde do logo" e "Verde do logo 2"', () => {
    expect(logoColorsOf(pixelsOf(['#166534', 2000], ['#4ADE80', 1000]))).toEqual([
      { name: 'Verde do logo', color: '#166534' },
      { name: 'Verde do logo 2', color: '#4ADE80' },
    ]);
  });

  it('tons que quase não diferem viram uma cor só, com o hex do tom mais frequente', () => {
    expect(logoColorsOf(pixelsOf(['#176636', 400], ['#166534', 2000], ['#156433', 300]))).toEqual([
      { name: 'Verde do logo', color: '#166534' },
    ]);
  });

  it('cor com menos de 5 % dos pixels que sobram fica de fora', () => {
    expect(logoColorsOf(pixelsOf(['#166534', 960], ['#D7261E', 40]))).toEqual([
      { name: 'Verde do logo', color: '#166534' },
    ]);
    expect(logoColorsOf(pixelsOf(['#166534', 950], ['#D7261E', 50]))).toHaveLength(2);
  });

  it('no máximo 3 cores, e a de menor área sai', () => {
    const colors = logoColorsOf(
      pixelsOf(['#D7261E', 400], ['#166534', 300], ['#1D4ED8', 200], ['#FACC15', 100]),
    );
    expect(colors.map((color) => color.color)).toEqual(['#D7261E', '#166534', '#1D4ED8']);
  });

  it('logo cinza é "Cinza do logo"; preto também entra', () => {
    expect(logoColorsOf(pixelsOf(['#808080', 800], ['#000000', 200]))).toEqual([
      { name: 'Cinza do logo', color: '#808080' },
      { name: 'Preto do logo', color: '#000000' },
    ]);
  });

  it('três nomes iguais numeram 2 e 3', () => {
    const names = logoColorsOf(pixelsOf(['#14532D', 500], ['#22C55E', 400], ['#86EFAC', 300])).map(
      (color) => color.name,
    );
    expect(names).toEqual(['Verde do logo', 'Verde do logo 2', 'Verde do logo 3']);
  });
});
