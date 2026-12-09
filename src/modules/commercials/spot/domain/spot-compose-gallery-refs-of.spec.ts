import { composeBlock, composeDescriptorFixture } from './spot-compose-descriptor.testutil';
import { composeCoverageRegions } from './spot-compose-coverage';
import { composeGalleryRefsOf } from './spot-compose-gallery-refs-of';

const IMAGE = '00000000-0000-4000-8000-0000000000e1';
const ELEMENT = '00000000-0000-4000-8000-0000000000e2';
const rect = { x: 0.1, y: 0.1, w: 0.2, h: 0.1 };

function withImports() {
  const descriptor = composeDescriptorFixture();
  composeBlock(descriptor, 'background').fill = { kind: 'image', imageId: IMAGE, color: '#FFFFFF' };
  composeBlock(descriptor, 'header').elements.push({
    id: ELEMENT,
    kind: 'image',
    rect,
    visible: true,
    imageId: IMAGE,
  });
  return descriptor;
}

describe('imagens importadas na peça composta', () => {
  it('o fundo e a imagem do cabeçalho entram nos usos da galeria, com o card', () => {
    const descriptor = withImports();
    const refs = composeGalleryRefsOf(descriptor);
    const header = composeBlock(descriptor, 'header');
    const background = composeBlock(descriptor, 'background');
    expect(refs.filter((ref) => ref.imageId === IMAGE)).toEqual([
      { imageId: IMAGE, blockId: background.id, elementId: null, label: 'A imagem do fundo' },
      { imageId: IMAGE, blockId: header.id, elementId: ELEMENT, label: 'A imagem do cabeçalho' },
    ]);
    expect(refs.length).toBe(2 + composeBlock(descriptor, 'offers').cards.length);
  });

  it('a imagem do cabeçalho conta como foto na cobertura', () => {
    const region = composeCoverageRegions(withImports()).find((item) => item.id === ELEMENT);
    expect(region?.kind).toBe('photo');
  });
});
