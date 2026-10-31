import {
  applyLexicon,
  initialBibleSheet,
  mergeBibleSheet,
  missingForApproval,
  validateLexicon,
} from './bible-sheet';
import { buildMasterViewPrompt } from './bible-master-view-prompt';
import { ceilCredits } from './spot-credits';

const desc = JSON.stringify({
  traits: ['young woman', 'red apron', 'curly hair', 'tall'],
  colors: ['red'],
  style: '3D animated',
  doNots: ['never remove the apron'],
});

describe('Bíblia: ficha', () => {
  it('v1 pré-preenchida do kit: figurino vazio e subject derivado (sem IA)', () => {
    const sheet = initialBibleSheet(desc);
    expect(sheet.wardrobe).toEqual([]);
    expect(sheet.subject).toBe('A 3D animated character with young woman, red apron, curly hair');
    expect(sheet.canonical.doNots).toEqual(['never remove the apron']);
    expect(initialBibleSheet(null).canonical.traits).toEqual([]);
  });

  it('aprovar exige figurino, subject, voz e vista mestre', () => {
    const sheet = initialBibleSheet(desc);
    expect(missingForApproval({ sheet, voiceId: null, masterViewAssetId: null })).toEqual([
      'wardrobe',
      'voice',
      'masterView',
    ]);
    const full = mergeBibleSheet(sheet, { wardrobe: [{ en: 'red apron' }] });
    expect(missingForApproval({ sheet: full, voiceId: 'v', masterViewAssetId: 'a' })).toEqual([]);
    expect(
      missingForApproval({
        sheet: { ...full, subject: ' ' },
        voiceId: 'v',
        masterViewAssetId: 'a',
      }),
    ).toEqual(['subject']);
  });

  it('patch parcial: canonical mescla por campo, wardrobe substitui', () => {
    const base = initialBibleSheet(desc);
    const next = mergeBibleSheet(base, {
      canonical: { style: 'flat 2D' } as never,
      wardrobe: [{ en: 'x' }],
    });
    expect(next.canonical.style).toBe('flat 2D');
    expect(next.canonical.traits).toHaveLength(4);
    expect(next.wardrobe).toEqual([{ en: 'x' }]);
  });
});

describe('Bíblia: léxico', () => {
  it('troca por palavra inteira, sem diferenciar maiúsculas; não mexe em outra palavra', () => {
    const lexicon = [{ term: 'Piccin', say: 'Pitchín' }];
    expect(applyLexicon('O Piccin abriu. PICCIN! Piccinato fica.', lexicon)).toBe(
      'O Pitchín abriu. Pitchín! Piccinato fica.',
    );
    expect(applyLexicon('R$ (promo) ok', [{ term: '(promo)', say: 'promoção' }])).toBe(
      'R$ promoção ok',
    );
  });

  it('valida termo vazio, termo > 40 e mais de 50 entradas', () => {
    expect(() => validateLexicon([{ term: ' ', say: 'a' }])).toThrow(
      expect.objectContaining({ code: 'BIBLE_LEXICON_INVALID' }),
    );
    expect(() => validateLexicon([{ term: 'a'.repeat(41), say: 'a' }])).toThrow(/termo/);
    expect(() =>
      validateLexicon(Array.from({ length: 51 }, () => ({ term: 'a', say: 'b' }))),
    ).toThrow(/50/);
    expect(validateLexicon([{ term: ' Piccin ', say: ' Pitchín ' }])).toEqual([
      { term: 'Piccin', say: 'Pitchín' },
    ]);
  });
});

describe('vista mestre e créditos', () => {
  it('prompt trava figurino e doNots; cada candidato tem pose diferente', () => {
    const sheet = mergeBibleSheet(initialBibleSheet(desc), {
      wardrobe: [{ en: 'red apron' }, { en: 'white boots' }],
    });
    const [a, b] = [0, 1].map((idx) =>
      buildMasterViewPrompt({ sheet, idx, adjustments: 'sem boné' }),
    );
    expect(a).toContain('Locked wardrobe, never change it: red apron; white boots.');
    expect(a).toContain('Never: never remove the apron.');
    expect(a).toContain('sem boné');
    expect(a).not.toBe(b);
  });

  it('ceilCredits: 1 crédito = US$ 0,10, arredonda para cima, custo positivo nunca vira 0', () => {
    expect([1.8181, 0, 0.1, 0.100001, 0.0001, 0.1581].map(ceilCredits)).toEqual([
      19, 0, 1, 2, 1, 2,
    ]);
  });
});
