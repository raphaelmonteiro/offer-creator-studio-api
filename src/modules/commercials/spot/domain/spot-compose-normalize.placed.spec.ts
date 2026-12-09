import { asDescriptorDto } from '../dto/spot-compose-dto.testutil';
import type { SpotComposeDescriptor, SpotComposeImageCopies } from './spot-compose-descriptor';
import { composeBlock, composeDescriptorFixture } from './spot-compose-descriptor.testutil';
import { composeDescriptorHash } from './spot-compose-descriptor-hash';
import { placedCopy, withImageCopies } from './spot-compose-image-copies.testutil';
import { normalizeComposeDescriptor } from './spot-compose-normalize';

const FRANGO = 1;
const MACARRAO = 0;

const offers = (d: SpotComposeDescriptor) => composeBlock(d, 'offers');
const normalize = (d: SpotComposeDescriptor) => normalizeComposeDescriptor(asDescriptorDto(d));

/** O descritor de teste com `imageCopies` no card, depois da normalização. */
function normalizedWith(position: number, imageCopies: SpotComposeImageCopies) {
  return normalize(withImageCopies(composeDescriptorFixture(), position, imageCopies));
}

describe('normalizeComposeDescriptor: seis cópias e cópias soltas do card', () => {
  it.each([
    ['Seis cópias lado a lado', { count: 6 }],
    ['quatro cópias lado a lado', { count: 4 }],
    ['cinco cópias empilhadas', { count: 5, stacked: true }],
  ] as Array<[string, SpotComposeImageCopies]>)(
    '%s: o objeto sai como veio e o reenvio dá o mesmo',
    (_name, imageCopies) => {
      const once = normalizedWith(MACARRAO, imageCopies);

      expect(offers(once).cards[MACARRAO].imageCopies).toStrictEqual(imageCopies);
      expect(normalize(once)).toStrictEqual(once);
    },
  );

  it('Uma cópia solta: devolve o objeto como veio e normalizar o que saiu dá o mesmo', () => {
    const imageCopies = { count: 3, placed: [placedCopy(1, 0.55, 0.6, 0.35)] } as const;
    const once = normalizedWith(FRANGO, { ...imageCopies, placed: [...imageCopies.placed] });

    expect(offers(once).cards[FRANGO].imageCopies).toStrictEqual({
      count: 3,
      placed: [{ index: 1, x: 0.55, y: 0.6, w: 0.35 }],
    });
    expect(normalize(once)).toStrictEqual(once);
  });

  it('Várias cópias soltas na ordem: a lista sai inteira, na ordem recebida, e os outros cards não ganham o campo', () => {
    const placed = [
      placedCopy(0, 0.05, 0.05, 0.3),
      placedCopy(3, 0.5, 0.4, 0.25),
      placedCopy(5, 0.6, 0.65, 0.35),
    ];
    const once = normalizedWith(FRANGO, { count: 6, stacked: true, placed });

    expect(offers(once).cards[FRANGO].imageCopies).toStrictEqual({
      count: 6,
      stacked: true,
      placed,
    });
    expect(offers(once).cards[FRANGO].rect).toStrictEqual(
      offers(composeDescriptorFixture()).cards[FRANGO].rect,
    );
    const others = offers(once).cards.filter((_, position) => position !== FRANGO);
    expect(others.some((card) => 'imageCopies' in card)).toBe(false);
    expect(normalize(once)).toStrictEqual(once);
  });

  it('cada cópia solta sai como objeto simples novo, com as chaves index, x, y e w nessa ordem', () => {
    const body = withImageCopies(composeDescriptorFixture(), FRANGO, {
      count: 3,
      placed: [{ w: 0.35, y: 0.6, x: 0.55, index: 1 }],
    });
    const dto = asDescriptorDto(body);
    const [sent] = offers(dto as unknown as SpotComposeDescriptor).cards[FRANGO].imageCopies!
      .placed!;

    const out = normalizeComposeDescriptor(dto);
    const [entry] = offers(out).cards[FRANGO].imageCopies!.placed!;

    expect(entry).not.toBe(sent);
    expect(Object.getPrototypeOf(entry)).toBe(Object.prototype);
    expect(Object.keys(entry)).toEqual(['index', 'x', 'y', 'w']);
  });

  it('Card sem cópias soltas igual ao de antes: a chave placed não nasce e o hash é o do descritor sem cópias', () => {
    const plain = normalize(composeDescriptorFixture());
    const twoCopies = normalizedWith(MACARRAO, { count: 2 });

    expect(offers(plain).cards.some((card) => 'imageCopies' in card)).toBe(false);
    expect(composeDescriptorHash(plain)).toBe(composeDescriptorHash(composeDescriptorFixture()));
    expect(offers(twoCopies).cards[MACARRAO].imageCopies).not.toHaveProperty('placed');
    expect(Object.keys(offers(twoCopies).cards[MACARRAO].imageCopies!)).toEqual(['count']);
  });
});
