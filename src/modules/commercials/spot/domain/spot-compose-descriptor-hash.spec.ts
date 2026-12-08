import type { SpotComposeCard } from './spot-compose-descriptor';
import { composeBlock, composeDescriptorFixture } from './spot-compose-descriptor.testutil';
import { composeDescriptorHash } from './spot-compose-descriptor-hash';
import { placedCopy } from './spot-compose-image-copies.testutil';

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

  describe('cópias de imagens do card', () => {
    const hashWith = (imageCopies: SpotComposeCard['imageCopies']): string => {
      const descriptor = composeDescriptorFixture();
      composeBlock(descriptor, 'offers').cards[2].imageCopies = imageCopies;
      return composeDescriptorHash(descriptor);
    };
    const base = composeDescriptorHash(composeDescriptorFixture());

    it('mudar só o count ou só o stacked muda o hash, e cada combinação tem o seu', () => {
      const hashes = [
        hashWith({ count: 2 }),
        hashWith({ count: 3 }),
        hashWith({ count: 2, stacked: true }),
        hashWith({ count: 3, stacked: true }),
      ];

      expect(new Set([base, ...hashes]).size).toBe(5);
    });

    it('sem o campo o hash é o de antes, e o campo ausente não conta como undefined nem como uma cópia', () => {
      const withUndefined = composeDescriptorFixture();
      Object.assign(composeBlock(withUndefined, 'offers').cards[2], { imageCopies: undefined });

      expect(composeDescriptorHash(withUndefined)).toBe(base);
      expect(hashWith({ count: 2 })).not.toBe(base);
    });

    it('Cópias soltas mudam o hash: com e sem placed e com um x mudado são três hashes, e sem placed é o de antes', () => {
      const without = { count: 3 } as const;
      const placedAt = (x: number) => ({ ...without, placed: [placedCopy(1, x, 0.6, 0.35)] });
      const hashes = [hashWith(without), hashWith(placedAt(0.55)), hashWith(placedAt(0.56))];

      expect(new Set(hashes).size).toBe(3);
      expect(hashWith({ ...without })).toBe(hashes[0]);
      expect(hashes[0]).not.toBe(base);
      const antes = composeDescriptorFixture();
      composeBlock(antes, 'offers').cards[2].imageCopies = { count: 3 };
      expect(composeDescriptorHash(antes)).toBe(hashes[0]);
    });

    it('o index e a ordem das cópias soltas também entram no hash', () => {
      const two = [placedCopy(0, 0.1, 0.1, 0.3), placedCopy(2, 0.5, 0.5, 0.3)];

      expect(hashWith({ count: 3, placed: [placedCopy(1, 0.1, 0.1, 0.3)] })).not.toBe(
        hashWith({ count: 3, placed: [placedCopy(0, 0.1, 0.1, 0.3)] }),
      );
      expect(hashWith({ count: 3, placed: two })).not.toBe(
        hashWith({ count: 3, placed: [...two].reverse() }),
      );
    });
  });
});
