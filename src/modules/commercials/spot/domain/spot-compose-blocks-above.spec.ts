import { composeBlocksAboveCharacter } from './spot-compose-blocks-above';
import { composeBlock, composeDescriptorFixture } from './spot-compose-descriptor.testutil';

const typesAbove = (descriptor = composeDescriptorFixture()) =>
  composeBlocksAboveCharacter(descriptor).map((block) => block.type);

describe('composeBlocksAboveCharacter', () => {
  it('personagem acima de todos os blocos: nenhum bloco na frente', () => {
    expect(typesAbove()).toEqual([]);
  });

  it('atrás das ofertas (z 1,5): as ofertas e o rodapé, na ordem do descritor', () => {
    const descriptor = composeDescriptorFixture();
    composeBlock(descriptor, 'character').z = 1.5;
    expect(typesAbove(descriptor)).toEqual(['offers', 'footer']);
  });

  it('atrás de tudo menos do fundo: topo, ofertas e rodapé; o fundo nunca entra', () => {
    const descriptor = composeDescriptorFixture();
    composeBlock(descriptor, 'character').z = 0.5;
    expect(typesAbove(descriptor)).toEqual(['header', 'offers', 'footer']);
  });

  it('bloco escondido não fica na frente', () => {
    const descriptor = composeDescriptorFixture();
    composeBlock(descriptor, 'character').z = 1.5;
    composeBlock(descriptor, 'offers').visible = false;
    expect(typesAbove(descriptor)).toEqual(['footer']);
  });

  it('sem bloco de personagem não há ordem a respeitar', () => {
    const descriptor = composeDescriptorFixture();
    descriptor.blocks = descriptor.blocks.filter((block) => block.type !== 'character');
    expect(typesAbove(descriptor)).toEqual([]);
  });

  it('o personagem escondido ainda tem ordem: o que está acima dele segue acima', () => {
    const descriptor = composeDescriptorFixture();
    const character = composeBlock(descriptor, 'character');
    character.z = 1.5;
    character.visible = false;
    expect(typesAbove(descriptor)).toEqual(['offers', 'footer']);
  });
});
