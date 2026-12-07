import { buildKitReferencePrompt, parseCanonicalDesc } from './kit-prompts';

const sheet = (keepAccessories?: boolean) =>
  parseCanonicalDesc(
    JSON.stringify({
      traits: ['green cap'],
      colors: [],
      style: '',
      doNots: [],
      accessories: ['orange shopping basket'],
      keepAccessories,
    }),
  );

describe('a cesta do personagem no lugar da caixa', () => {
  it('na pose com produto segura a própria cesta, numa pose nova', () => {
    const prompt = buildKitReferencePrompt(3, sheet(true));

    expect(prompt).toContain('orange shopping basket');
    expect(prompt).toContain('NEW pose');
    expect(prompt).not.toMatch(/generic box|product box|hands are empty/);
  });

  it.each([0, 1, 2] as const)('a pose %i fica igual com ou sem a escolha', (slot) => {
    expect(buildKitReferencePrompt(slot, sheet(true))).toBe(buildKitReferencePrompt(slot, sheet()));
  });

  it('sem a escolha a pose com produto segue com a caixa genérica', () => {
    expect(buildKitReferencePrompt(3, sheet())).toContain('plain generic box');
  });
});
