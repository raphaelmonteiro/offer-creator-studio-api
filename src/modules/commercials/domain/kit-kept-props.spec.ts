import { buildMasterViewPrompt } from '../spot/domain/bible-master-view-prompt';
import { initialBibleSheet } from '../spot/domain/bible-sheet';
import { buildKitReferencePrompt, parseCanonicalDesc } from './kit-prompts';

const raw = (keepAccessories?: boolean) =>
  JSON.stringify({
    traits: ['green cap'],
    colors: [],
    style: '',
    doNots: [],
    accessories: ['orange shopping basket'],
    keepAccessories,
  });

describe('personagem que fica com o que segura', () => {
  it.each([0, 1, 2, 3] as const)('no slot %i segura a cesta, sem caixa nem mãos vazias', (slot) => {
    const prompt = buildKitReferencePrompt(slot, parseCanonicalDesc(raw(true)));

    expect(prompt).toContain('ALWAYS holds this');
    expect(prompt).toContain('orange shopping basket');
    expect(prompt).not.toMatch(/generic box|product box|hands are empty|arms relaxed/);
  });

  it('sem a escolha, os acessórios seguem fora das referências', () => {
    expect(buildKitReferencePrompt(0, parseCanonicalDesc(raw()))).toContain('hands are empty');
    expect(buildKitReferencePrompt(3, parseCanonicalDesc(raw()))).toContain('plain generic box');
  });

  it('a vista mestre do spot também mantém a cesta', () => {
    const prompt = buildMasterViewPrompt({ sheet: initialBibleSheet(raw(true)), idx: 0 });

    expect(prompt).toContain('orange shopping basket');
    expect(prompt).not.toContain('no props');
  });
});
