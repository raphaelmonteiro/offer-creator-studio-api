import { deriveSubject, mergeBibleSheet, sheetForView } from './bible-sheet';

const canonical = {
  traits: ['mustache'],
  colors: [],
  style: '3D',
  doNots: [],
  pt: { traits: ['bigode'], style: '3D' },
};
const sheet = { canonical, wardrobe: [], proportions: null, subject: deriveSubject(canonical) };

describe('resumo do personagem em português', () => {
  it('ficha com o resumo automático ganha o automático em português na leitura', () => {
    expect(sheetForView(sheet).subjectPt).toBe('Personagem em estilo 3D com bigode');
  });

  it('resumo reescrito à mão em inglês não ganha português, e o português salvo fica', () => {
    expect(sheetForView({ ...sheet, subject: 'A butcher' }).subjectPt).toBeUndefined();
    expect(sheetForView({ ...sheet, subjectPt: 'Um açougueiro' }).subjectPt).toBe('Um açougueiro');
  });

  it('patch só com o inglês descarta o português antigo; patch sem resumo o mantém', () => {
    const saved = { ...sheet, subjectPt: 'Um açougueiro' };
    expect(mergeBibleSheet(saved, { subject: 'A baker' }).subjectPt).toBeUndefined();
    expect(mergeBibleSheet(saved, { wardrobe: [] }).subjectPt).toBe('Um açougueiro');
  });
});
