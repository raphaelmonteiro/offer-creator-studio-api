import { inspectionFrom, inspectMock, parseInspectionVerdict } from './spot-inspection';

describe('spot-inspection', () => {
  it('lê o JSON da visão, mesmo com texto em volta, e recusa o que não é o esperado', () => {
    expect(
      parseInspectionVerdict('```json\n{"inventedText": true, "inventedFace": false}\n```'),
    ).toEqual({ inventedText: true, inventedFace: false });
    expect(parseInspectionVerdict('sem json')).toBeNull();
    expect(parseInspectionVerdict('{"inventedText": "sim"}')).toBeNull();
    expect(parseInspectionVerdict('{quebrado')).toBeNull();
  });

  it('veredito limpo = ok; texto e rosto viram notas pt-BR e status flagged', () => {
    expect(inspectionFrom({ inventedText: false, inventedFace: false }, 'over_art')).toEqual({
      status: 'ok',
      inventedText: false,
      inventedFace: false,
      notes: [],
    });
    const flagged = inspectionFrom({ inventedText: true, inventedFace: true }, 'full_frame');
    expect(flagged.status).toBe('flagged');
    expect(flagged.inventedText).toBe(true);
    expect(flagged.notes).toHaveLength(2);
    expect(flagged.notes[0]).toMatch(/quadro.*slogan/);
    expect(flagged.notes[1]).toMatch(/rosto/);
  });

  it('sem veredito: indisponível, com a nota de "não conferido"', () => {
    expect(inspectionFrom(null, 'over_art')).toEqual({
      status: 'unavailable',
      notes: ['Não foi possível conferir automaticamente.'],
    });
  });

  it('MC_SPOT_INSPECT_MOCK inválido derruba com erro legível', () => {
    expect(inspectMock({})).toBe('ok');
    expect(() => inspectMock({ MC_SPOT_INSPECT_MOCK: 'x' })).toThrow(/MC_SPOT_INSPECT_MOCK/);
  });
});
