import { parseTextVision } from './spot-text-vision';

describe('parseTextVision', () => {
  it('lê hasText e caixas, mesmo com texto em volta do JSON', () => {
    expect(
      parseTextVision('claro:\n{"hasText": true, "boxes": [{"x":0.1,"y":0.2,"w":0.3,"h":0.1}]}'),
    ).toEqual({ hasText: true, boxes: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.1 }] });
    expect(parseTextVision('{"hasText": false}')).toEqual({ hasText: false, boxes: [] });
  });

  it('resposta que não é o JSON esperado vira null (indisponível, nunca "sem texto")', () => {
    expect(parseTextVision('não sei')).toBeNull();
    expect(parseTextVision('{"hasText": "sim"}')).toBeNull();
    expect(parseTextVision('{quebrado')).toBeNull();
  });
});
