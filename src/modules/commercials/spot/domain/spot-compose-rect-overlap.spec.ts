import { rectOverlapArea } from './spot-compose-rect-overlap';

const rect = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });

describe('rectOverlapArea (interseção de dois retângulos da peça)', () => {
  it('sobreposição parcial: largura × altura da interseção', () => {
    expect(rectOverlapArea(rect(0.52, 0.3, 0.42, 0.18), rect(0.15, 0.44, 0.42, 0.18))).toBeCloseTo(
      0.05 * 0.04,
      10,
    );
  });

  it('um dentro do outro: a área do menor', () => {
    expect(rectOverlapArea(rect(0, 0, 1, 1), rect(0.2, 0.2, 0.1, 0.3))).toBeCloseTo(0.03, 10);
  });

  it('é simétrica', () => {
    const a = rect(0.1, 0.1, 0.4, 0.4);
    const b = rect(0.3, 0.2, 0.4, 0.4);
    expect(rectOverlapArea(a, b)).toBe(rectOverlapArea(b, a));
  });

  it.each([
    ['lado a lado, só a borda em comum', rect(0, 0, 0.5, 0.5), rect(0.5, 0, 0.5, 0.5)],
    ['um embaixo do outro, só a borda em comum', rect(0, 0, 0.5, 0.5), rect(0, 0.5, 0.5, 0.5)],
    ['só o canto em comum', rect(0, 0, 0.5, 0.5), rect(0.5, 0.5, 0.5, 0.5)],
    ['separados', rect(0, 0, 0.2, 0.2), rect(0.6, 0.6, 0.2, 0.2)],
  ])('%s: área 0', (_name, a, b) => {
    expect(rectOverlapArea(a, b)).toBe(0);
  });
});
