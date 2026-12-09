import { parseWardrobe } from './spot-bible-wardrobe.service';

describe('parseWardrobe', () => {
  it('mantém só peças com os dois idiomas, aparadas, no máximo 8', () => {
    const items = [
      { en: ' red apron ', pt: ' avental vermelho ' },
      { en: 'hat', pt: '' },
      ...Array.from({ length: 10 }, (_, i) => ({ en: `item ${i}`, pt: `peça ${i}` })),
    ];
    const parsed = parseWardrobe(JSON.stringify({ items }));
    expect(parsed).toHaveLength(8);
    expect(parsed[0]).toEqual({ en: 'red apron', pt: 'avental vermelho' });
    expect(parsed[1]).toEqual({ en: 'item 0', pt: 'peça 0' });
    expect(parseWardrobe(null)).toEqual([]);
  });
});
