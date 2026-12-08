import type {
  SpotComposeCard,
  SpotComposeDescriptor,
  SpotComposeImageCopies,
} from './spot-compose-descriptor';
import { composeBlock, composeDescriptorFixture } from './spot-compose-descriptor.testutil';
import { placedCopy } from './spot-compose-image-copies.testutil';
import { composedCardChange } from './spot-composed-card-change';

const cardsOf = (descriptor: SpotComposeDescriptor) => composeBlock(descriptor, 'offers').cards;

/** O descritor de teste com a mudança que o teste faz (devolve o novo; o atual é o `composeDescriptorFixture()` de cada chamada). */
const changed = (change: (descriptor: SpotComposeDescriptor) => void): SpotComposeDescriptor => {
  const next = composeDescriptorFixture();
  change(next);
  return next;
};

const refusedWith = (next: SpotComposeDescriptor) => {
  try {
    composedCardChange(composeDescriptorFixture(), next);
  } catch (err) {
    return err as { code: string; message: string };
  }
  throw new Error('a mudança devia ser recusada');
};

const CHANGE_INVALID = {
  code: 'SPOT_COMPOSED_CHANGE_INVALID',
  message: 'Só o nome, os preços e a unidade de um card podem mudar aqui.',
};

describe('composedCardChange (D-19)', () => {
  it('preço de um card falado: devolve o id do card e spoken true', () => {
    const next = changed((d) => (cardsOf(d)[1].price = '3,99'));

    expect(composedCardChange(composeDescriptorFixture(), next)).toEqual({
      cardId: cardsOf(next)[1].id,
      spoken: true,
    });
  });

  it('preço de um card só na tela: spoken false', () => {
    const next = changed((d) => (cardsOf(d)[5].price = '13,90'));

    expect(composedCardChange(composeDescriptorFixture(), next)).toEqual({
      cardId: cardsOf(next)[5].id,
      spoken: false,
    });
  });

  it.each([
    ['o nome', (d: SpotComposeDescriptor) => (cardsOf(d)[2].name = 'Frango Assado Grande')],
    ['o preço "de"', (d: SpotComposeDescriptor) => (cardsOf(d)[1].originalPrice = '5,99')],
    ['o preço "de" que sai', (d: SpotComposeDescriptor) => (cardsOf(d)[0].originalPrice = null)],
    ['a unidade', (d: SpotComposeDescriptor) => (cardsOf(d)[0].unit = 'kg')],
    ['a unidade que sai', (d: SpotComposeDescriptor) => (cardsOf(d)[4].unit = null)],
  ])('muda só %s de um card: vale', (_name, change) => {
    const next = changed(change);

    expect(composedCardChange(composeDescriptorFixture(), next).cardId).toEqual(expect.any(String));
  });

  it('os quatro campos permitidos de um card ao mesmo tempo: vale, ainda um card só', () => {
    const next = changed((d) => {
      Object.assign(cardsOf(d)[3], {
        name: 'Leite Integral 1L Tipo A',
        price: '5,19',
        originalPrice: '6,49',
        unit: 'cx',
      });
    });

    expect(composedCardChange(composeDescriptorFixture(), next).cardId).toBe(cardsOf(next)[3].id);
  });

  it('nada mudou: SPOT_OFFER_UNCHANGED', () => {
    expect(refusedWith(composeDescriptorFixture())).toMatchObject({
      code: 'SPOT_OFFER_UNCHANGED',
    });
  });

  it('dois cards mudaram: SPOT_COMPOSED_CHANGE_INVALID', () => {
    const next = changed((d) => {
      cardsOf(d)[0].price = '17,90';
      cardsOf(d)[1].price = '3,99';
    });

    expect(refusedWith(next)).toMatchObject(CHANGE_INVALID);
  });

  it.each([
    ['o slogan', (d: SpotComposeDescriptor) => (d.speech.opening.text = 'Outra abertura!')],
    ['a posição do card', (d: SpotComposeDescriptor) => (cardsOf(d)[0].rect.x = 0.1)],
    ['a ordem da fala do card', (d: SpotComposeDescriptor) => (cardsOf(d)[5].spokenOrder = 6)],
    ['a foto do card', (d: SpotComposeDescriptor) => (cardsOf(d)[0].galleryImageId = 'outra')],
    ['o selo do card', (d: SpotComposeDescriptor) => (cardsOf(d)[1].badge = 'Novo')],
    [
      'o estilo do bloco de ofertas',
      (d: SpotComposeDescriptor) => (composeBlock(d, 'offers').style.priceColor = '#FF0000'),
    ],
    ['o formato', (d: SpotComposeDescriptor) => (d.format = '4:5')],
    ['o arranjo', (d: SpotComposeDescriptor) => (d.arrangement = 'blank')],
    ['o personagem', (d: SpotComposeDescriptor) => (composeBlock(d, 'character').rect.y = 0.5)],
    ['o fundo', (d: SpotComposeDescriptor) => (composeBlock(d, 'background').visible = false)],
  ])(
    'mudou também %s: SPOT_COMPOSED_CHANGE_INVALID, mesmo com o preço de um card certo',
    (_n, change) => {
      const next = changed((d) => {
        cardsOf(d)[1].price = '3,99';
        change(d);
      });

      expect(refusedWith(next)).toMatchObject(CHANGE_INVALID);
    },
  );

  it('mudou só uma coisa fora dos campos permitidos, sem preço novo: SPOT_COMPOSED_CHANGE_INVALID e não SPOT_OFFER_UNCHANGED', () => {
    const next = changed((d) => (d.speech.closing.text = 'Volte sempre!'));

    expect(refusedWith(next)).toMatchObject(CHANGE_INVALID);
  });

  it('card novo ou card que saiu: SPOT_COMPOSED_CHANGE_INVALID', () => {
    const added = changed((d) => {
      const offers = composeBlock(d, 'offers');
      offers.cards.push({ ...offers.cards[0], id: 'card-novo' });
    });
    const removed = changed((d) => composeBlock(d, 'offers').cards.pop());

    expect(refusedWith(added)).toMatchObject(CHANGE_INVALID);
    expect(refusedWith(removed)).toMatchObject(CHANGE_INVALID);
  });

  it('o id do card trocado por outro: SPOT_COMPOSED_CHANGE_INVALID', () => {
    const next = changed((d) => (cardsOf(d)[0].id = 'outro-id'));

    expect(refusedWith(next)).toMatchObject(CHANGE_INVALID);
  });

  it('um card mudou e a lista de cards perdeu a ordem: SPOT_COMPOSED_CHANGE_INVALID', () => {
    const next = changed((d) => {
      const offers = composeBlock(d, 'offers');
      offers.cards.reverse();
      offers.cards[0].price = '13,90';
    });

    expect(refusedWith(next)).toMatchObject(CHANGE_INVALID);
  });

  it('o descritor atual não é alterado', () => {
    const current = composeDescriptorFixture();
    const before = JSON.stringify(current);
    composedCardChange(
      current,
      changed((d) => (cardsOf(d)[1].price = '3,99')),
    );

    expect(JSON.stringify(current)).toBe(before);
  });

  describe('cópias de imagens do card (O preço mudou não muda as cópias)', () => {
    const withCopies = (imageCopies: SpotComposeCard['imageCopies']): SpotComposeDescriptor => {
      const descriptor = composeDescriptorFixture();
      cardsOf(descriptor)[2].imageCopies = imageCopies;
      return descriptor;
    };

    const refusals: Array<
      [string, SpotComposeCard['imageCopies'], SpotComposeCard['imageCopies']]
    > = [
      ['pôr cópias que o card não tinha', undefined, { count: 3 }],
      ['tirar as cópias que o card tinha', { count: 3 }, undefined],
      ['trocar a contagem', { count: 2 }, { count: 3 }],
      ['trocar o modo', { count: 3 }, { count: 3, stacked: true }],
    ];

    it.each(refusals)(
      '%s com o preço certo: SPOT_COMPOSED_CHANGE_INVALID',
      (_name, before, after) => {
        const next = withCopies(after);
        cardsOf(next)[2].price = '28,90';

        expect(() => composedCardChange(withCopies(before), next)).toThrow(
          expect.objectContaining(CHANGE_INVALID),
        );
      },
    );

    it('as mesmas cópias com o preço mudado: vale, e o card é o mesmo', () => {
      const current = withCopies({ count: 3, stacked: true });
      const next = withCopies({ count: 3, stacked: true });
      cardsOf(next)[2].price = '28,90';

      expect(composedCardChange(current, next)).toEqual({
        cardId: cardsOf(next)[2].id,
        spoken: true,
      });
    });

    const placed = (x: number): SpotComposeImageCopies => ({
      count: 3,
      placed: [placedCopy(1, x, 0.6, 0.35)],
    });

    const noPlaced: SpotComposeImageCopies = { count: 3 };
    const otherIndex: SpotComposeImageCopies = {
      count: 3,
      placed: [placedCopy(2, 0.55, 0.6, 0.35)],
    };
    const placedRefusals: Array<[string, SpotComposeImageCopies, SpotComposeImageCopies]> = [
      ['pôr uma cópia solta que o card não tinha', noPlaced, placed(0.55)],
      ['tirar a cópia solta que o card tinha', placed(0.55), noPlaced],
      ['mover a cópia solta', placed(0.55), placed(0.56)],
      ['trocar a cópia solta de número', placed(0.55), otherIndex],
    ];

    it.each(placedRefusals)(
      'O preço mudou não muda as posições: %s com o preço certo é SPOT_COMPOSED_CHANGE_INVALID',
      (_name, before, after) => {
        const next = withCopies(after);
        cardsOf(next)[2].price = '28,90';

        expect(() => composedCardChange(withCopies(before), next)).toThrow(
          expect.objectContaining(CHANGE_INVALID),
        );
      },
    );

    it('O preço mudou mantém as posições: as mesmas cópias soltas com o preço mudado valem, e o card é o mesmo', () => {
      const current = withCopies(placed(0.55));
      const next = withCopies(placed(0.55));
      cardsOf(next)[2].price = '28,90';

      expect(composedCardChange(current, next)).toEqual({
        cardId: cardsOf(next)[2].id,
        spoken: true,
      });
    });
  });
});
