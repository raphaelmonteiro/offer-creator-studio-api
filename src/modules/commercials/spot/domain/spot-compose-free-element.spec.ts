import { composeBlocksOf } from './spot-compose-blocks-of';
import { composeCoverageRegions } from './spot-compose-coverage';
import { composeDescriptorFixture } from './spot-compose-descriptor.testutil';
import { frameRule } from './spot-compose-rules-geometry';

const rect = { x: -0.1, y: -0.05, w: 0.4, h: 0.2 };
const moved = (kind: 'logo' | 'text') => {
  const document = composeDescriptorFixture();
  const [header] = composeBlocksOf(document, 'header');
  header.elements = [{ ...header.elements[0], kind, rect, visible: true } as never];
  return document;
};
const check = (document: ReturnType<typeof moved>) => () => frameRule(document, {} as never);

describe('logo e imagem com parte fora da peça', () => {
  it('o logo que passa da borda é aceito; o texto não', () => {
    expect(check(moved('logo'))).not.toThrow();
    expect(check(moved('text'))).toThrow('passa da borda');
  });

  it('o logo todo fora da peça é recusado', () => {
    const document = moved('logo');
    composeBlocksOf(document, 'header')[0].elements[0].rect = { ...rect, x: -0.5 };
    expect(check(document)).toThrow();
  });

  it('o destaque usa só a parte que está dentro da peça', () => {
    const box = composeCoverageRegions(moved('logo')).find((r) => r.kind === 'logo').box;
    expect([box.x, box.y]).toEqual([0, 0]);
    expect(box.w).toBeCloseTo(0.3);
    expect(box.h).toBeCloseTo(0.15);
  });
});
