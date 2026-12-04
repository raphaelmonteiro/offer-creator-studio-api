import { composeBlock, composeDescriptorFixture } from './spot-compose-descriptor.testutil';
import { composeDescriptorHash } from './spot-compose-descriptor-hash';

describe('composeDescriptorHash', () => {
  it('64 hexadecimais minúsculos, o mesmo para o mesmo descritor', () => {
    const hash = composeDescriptorHash(composeDescriptorFixture());

    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(composeDescriptorHash(composeDescriptorFixture())).toBe(hash);
  });

  it('não depende da ordem das chaves, em nenhum nível: é o JSON canônico', () => {
    const descriptor = composeDescriptorFixture();
    const reversed = JSON.parse(
      JSON.stringify(descriptor, (_key, value) =>
        value && typeof value === 'object' && !Array.isArray(value)
          ? Object.fromEntries(Object.entries(value).reverse())
          : value,
      ),
    );

    expect(Object.keys(reversed)).not.toEqual(Object.keys(descriptor));
    expect(composeDescriptorHash(reversed)).toBe(composeDescriptorHash(descriptor));
  });

  it('muda com qualquer valor do descritor (o preço de um card) e com a ordem dos blocos', () => {
    const base = composeDescriptorHash(composeDescriptorFixture());
    const price = composeDescriptorFixture();
    composeBlock(price, 'offers').cards[0].price = '18,91';
    const order = composeDescriptorFixture();
    order.blocks.reverse();

    expect(composeDescriptorHash(price)).not.toBe(base);
    expect(composeDescriptorHash(order)).not.toBe(base);
  });
});
