import { asDescriptorDto } from '../dto/spot-compose-dto.testutil';
import { clientCardCopy, withClientCard } from './spot-compose-client-card.testutil';
import { SpotComposeDescriptor } from './spot-compose-descriptor';
import { composeBlock, composeDescriptorFixture } from './spot-compose-descriptor.testutil';
import { normalizeComposeDescriptor } from './spot-compose-normalize';

const offers = (d: SpotComposeDescriptor) => composeBlock(d, 'offers');
const normalize = (d: SpotComposeDescriptor) => normalizeComposeDescriptor(asDescriptorDto(d));

describe('normalizeComposeDescriptor: a cópia do card do cliente passa sem mudar', () => {
  it('devolve a cópia como chegou, sem aparar, reordenar nem acrescentar chaves', () => {
    const copy = clientCardCopy({
      name: '  Card  Promo Amarelo ',
      snapshot: {
        theme: { z: ' com espaço ', colors: { priceText: '#ffe600' }, a: [3, 1, 2] },
        fonts: {},
      },
    });

    const out = offers(normalize(withClientCard(composeDescriptorFixture(), copy)));

    expect(out.style.clientCard).toStrictEqual(copy);
    expect(Object.keys(out.style.clientCard!.snapshot.theme as object)).toEqual([
      'z',
      'colors',
      'a',
    ]);
  });

  it('salvar o descritor lido grava o mesmo descritor (o reenvio é idempotente)', () => {
    const once = normalize(withClientCard(composeDescriptorFixture()));

    expect(normalize(once)).toStrictEqual(once);
    expect(offers(once).style.clientCard).toStrictEqual(clientCardCopy());
  });

  it('a cópia não cria a chave quando ausente: nem undefined, nem null', () => {
    const out = offers(normalize(composeDescriptorFixture()));

    expect(out.style).not.toHaveProperty('clientCard');
    expect(Object.keys(out.style)).not.toContain('clientCard');
  });

  it('as outras chaves do estilo seguem como antes ao lado da cópia', () => {
    const plain = offers(normalize(composeDescriptorFixture())).style;
    const withCopy = offers(normalize(withClientCard(composeDescriptorFixture()))).style;

    const { clientCard, ...rest } = withCopy;
    expect(clientCard).toBeDefined();
    expect(rest).toStrictEqual(plain);
  });
});
