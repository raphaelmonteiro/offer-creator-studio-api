import { withBackgroundIds } from './spot-compose-background-ids';
import { composeBlocksOf } from './spot-compose-blocks-of';
import { composeDescriptorFixture } from './spot-compose-descriptor.testutil';

const withAi = () => {
  const document = composeDescriptorFixture();
  const [background] = composeBlocksOf(document, 'background');
  background.fill = { kind: 'ai', imageId: 'b' } as typeof background.fill;
  background.ai.generatedIds = ['a', 'b', 'sumido'];
  return document;
};

describe('withBackgroundIds (cópia do rascunho)', () => {
  it('troca o fundo em uso e a lista, e tira da lista o que não foi copiado', () => {
    const [background] = composeBlocksOf(
      withBackgroundIds(
        withAi(),
        new Map([
          ['a', 'A'],
          ['b', 'B'],
        ]),
      ),
      'background',
    );
    expect(background.fill).toMatchObject({ kind: 'ai', imageId: 'B' });
    expect(background.ai.generatedIds).toEqual(['A', 'B']);
  });

  it('o fundo em uso sem par fica como está, e a peça original não muda', () => {
    const original = withAi();
    const [copied] = composeBlocksOf(withBackgroundIds(original, new Map()), 'background');
    expect(copied.fill).toMatchObject({ imageId: 'b' });
    expect(copied.ai.generatedIds).toEqual([]);
    expect(composeBlocksOf(original, 'background')[0].ai.generatedIds).toEqual([
      'a',
      'b',
      'sumido',
    ]);
  });
});
