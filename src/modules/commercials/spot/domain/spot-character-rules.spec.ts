import { assertComposeRules, SPOT_COMPOSE_DOCUMENT_RULES } from './spot-compose-document-rules';
import {
  characterCutOnFaceRule,
  characterFaceInFrameRule,
  characterMinSizeRule,
} from './spot-character-rules';
import {
  characterContext,
  descriptorWithCharacter,
  readyCutout,
  WIDE_MASK,
} from './spot-character-rules.testutil';
import { COMPOSE_IDS } from './spot-compose-descriptor.testutil';
import type { SpotComposeRect } from './spot-compose-descriptor';
import { composeRuleContext } from './spot-compose-rules.testutil';
import { characterSizeRule, frameRule } from './spot-compose-rules-geometry';
import type { SpotRuleError } from './spot-errors';

const MESSAGE =
  'Este é o menor tamanho permitido: menor que isso, a boca não fica legível na fala.';
const rect = (x: number, y: number, w: number, h: number): SpotComposeRect => ({ x, y, w, h });
const refusal = (run: () => void): SpotRuleError => {
  try {
    run();
  } catch (err) {
    return err as SpotRuleError;
  }
  throw new Error('a regra deveria recusar');
};

describe('registro em SPOT_COMPOSE_DOCUMENT_RULES', () => {
  it('as três regras vêm depois das da 56, nesta ordem (posição relativa, não o tamanho da lista)', () => {
    const at = (rule: unknown) => SPOT_COMPOSE_DOCUMENT_RULES.indexOf(rule as never);
    expect(at(characterMinSizeRule)).toBeGreaterThan(at(characterSizeRule));
    expect(at(characterMinSizeRule)).toBeGreaterThan(at(frameRule));
    expect(at(characterCutOnFaceRule)).toBe(at(characterMinSizeRule) + 1);
    expect(at(characterFaceInFrameRule)).toBe(at(characterCutOnFaceRule) + 1);
  });
});

describe('characterMinSizeRule (D-7)', () => {
  const run = (
    descriptor: ReturnType<typeof descriptorWithCharacter>,
    character = characterContext(readyCutout(WIDE_MASK)),
    format?: '4:5',
  ) => {
    if (format) descriptor.format = format;
    characterMinSizeRule(descriptor, composeRuleContext({ character }));
  };

  it('busto de figura larga em 9:16: o mínimo é 19,2 % da largura, e abaixo disso é 422', () => {
    const error = refusal(() =>
      run(descriptorWithCharacter('bust', rect(0.3, 0.5, 0.19, 0.3), 0.5)),
    );
    expect(error.code).toBe('SPOT_COMPOSE_CHARACTER_TOO_SMALL');
    expect(error.message).toBe(MESSAGE);
    expect(error.details).toEqual({
      blockId: COMPOSE_IDS.character,
      minPct: expect.closeTo(19.2, 6),
    });
    expect(() =>
      run(descriptorWithCharacter('bust', rect(0.3, 0.5, 0.192, 0.3), 0.5)),
    ).not.toThrow();
  });

  it('meio corpo mede a largura do mesmo jeito', () => {
    expect(() => run(descriptorWithCharacter('half_body', rect(0.3, 0.3, 0.19, 0.5), 0.7))).toThrow(
      MESSAGE,
    );
    expect(() =>
      run(descriptorWithCharacter('half_body', rect(0.3, 0.3, 0.2, 0.5), 0.7)),
    ).not.toThrow();
  });

  it('em 4:5 a figura larga cabe no piso de 18 %: a escala não exige mais', () => {
    const descriptor = descriptorWithCharacter('bust', rect(0.3, 0.5, 0.18, 0.3), 0.5);
    expect(() => run(descriptor, undefined, '4:5')).not.toThrow();
    const smaller = descriptorWithCharacter('bust', rect(0.3, 0.5, 0.17, 0.3), 0.5);
    expect(refusal(() => run(smaller, undefined, '4:5')).details).toEqual({
      blockId: COMPOSE_IDS.character,
      minPct: 18,
    });
  });

  it('a figura do Fazendeiro dá 17,9 % no busto: vale o piso de 18 %', () => {
    const farmer = characterContext();
    expect(() =>
      run(descriptorWithCharacter('bust', rect(0.3, 0.5, 0.18, 0.3), 0.44), farmer),
    ).not.toThrow();
    expect(
      refusal(() => run(descriptorWithCharacter('bust', rect(0.3, 0.5, 0.15, 0.3), 0.44), farmer))
        .details,
    ).toEqual({
      blockId: COMPOSE_IDS.character,
      minPct: 18,
    });
  });

  it('cortado na borda mede a altura: 15 % é 422, 18 % passa', () => {
    expect(
      refusal(() => run(descriptorWithCharacter('edge_cut', rect(0.3, 0.9, 0.5, 0.15)))).details,
    ).toEqual({
      blockId: COMPOSE_IDS.character,
      minPct: 18,
    });
    expect(() =>
      run(descriptorWithCharacter('edge_cut', rect(0.3, 0.9, 0.05, 0.18))),
    ).not.toThrow();
  });

  it('o inteiro fica com a regra da 56: esta não responde, e a lista inteira recusa pela da 56', () => {
    const small = descriptorWithCharacter('full', rect(0.05, 0.82, 0.1, 0.15));
    expect(() => run(small)).not.toThrow();
    expect(() =>
      assertComposeRules(small, composeRuleContext({ character: characterContext() })),
    ).toThrow(MESSAGE);
  });

  it('recorte em falha: só o piso de 18 %, mesmo onde a escala pediria mais', () => {
    const failed = characterContext({ ok: false, reason: 'NO_FIGURE' });
    expect(() =>
      run(descriptorWithCharacter('bust', rect(0.3, 0.5, 0.18, 0.3), 0.5), failed),
    ).not.toThrow();
    expect(
      refusal(() => run(descriptorWithCharacter('bust', rect(0.3, 0.5, 0.17, 0.3), 0.5), failed))
        .details,
    ).toEqual({
      blockId: COMPOSE_IDS.character,
      minPct: 18,
    });
    expect(() =>
      run(descriptorWithCharacter('edge_cut', rect(0.3, 0.9, 0.5, 0.15)), failed),
    ).toThrow(MESSAGE);
  });

  it('sem contexto do personagem (kit apagado, ficha em rascunho, carregador ausente) não responde', () => {
    const descriptor = descriptorWithCharacter('bust', rect(0.3, 0.5, 0.05, 0.3), 0.5);
    expect(() =>
      characterMinSizeRule(descriptor, composeRuleContext({ character: null })),
    ).not.toThrow();
    expect(() => characterMinSizeRule(descriptor, composeRuleContext())).not.toThrow();
  });
});

describe('characterCutOnFaceRule (D-3)', () => {
  const run = (
    ratio: number | null,
    framing: 'bust' | 'half_body' | 'full' | 'edge_cut' = 'bust',
    character = characterContext(),
  ) =>
    characterCutOnFaceRule(
      descriptorWithCharacter(framing, rect(0.3, 0.5, 0.3, 0.3), ratio),
      composeRuleContext({ character }),
    );

  it('o pescoço do Fazendeiro é 0,22: a linha em 0,15 é 422 com minRatio 0,25 e o texto do queixo', () => {
    const error = refusal(() => run(0.15));
    expect(error.code).toBe('SPOT_COMPOSE_CUT_ON_FACE');
    expect(error.message).toBe(
      'A linha do corte não pode passar pelo rosto. Ela para logo abaixo do queixo.',
    );
    expect(error.details).toEqual({ blockId: COMPOSE_IDS.character, minRatio: 0.25 });
  });

  it('em 0,25 e acima passa, no busto e no meio corpo; logo abaixo de 0,25 recusa', () => {
    expect(() => run(0.25)).not.toThrow();
    expect(() => run(0.44)).not.toThrow();
    expect(() => run(0.25, 'half_body')).not.toThrow();
    expect(() => run(0.2499)).toThrow('queixo');
    expect(() => run(0.2, 'half_body')).toThrow('queixo');
  });

  it('inteiro e cortado na borda não têm linha, e o recorte em falha não confere a linha', () => {
    expect(() => run(null, 'full')).not.toThrow();
    expect(() => run(0.1, 'edge_cut')).not.toThrow();
    expect(() =>
      run(0.1, 'bust', characterContext({ ok: false, reason: 'NO_FIGURE' })),
    ).not.toThrow();
  });

  it('a linha sem valor (a forma é do 400) e o contexto ausente não respondem', () => {
    expect(() => run(null)).not.toThrow();
    expect(() =>
      characterCutOnFaceRule(
        descriptorWithCharacter('bust', rect(0, 0, 1, 1), 0.1),
        composeRuleContext({ character: null }),
      ),
    ).not.toThrow();
  });
});

describe('characterFaceInFrameRule (D-9)', () => {
  const run = (
    descriptor: ReturnType<typeof descriptorWithCharacter>,
    character = characterContext(),
  ) => characterFaceInFrameRule(descriptor, composeRuleContext({ character }));
  const full = (r: SpotComposeRect) => descriptorWithCharacter('full', r);

  it('rosto acima da borda de cima: 422 com a mensagem nova e só o blockId', () => {
    const error = refusal(() => run(full(rect(0.3, -0.1, 0.2, 0.4))));
    expect(error.code).toBe('SPOT_COMPOSE_OUT_OF_FRAME');
    expect(error.message).toBe(
      'O rosto do personagem precisa ficar dentro da peça: traga-o para dentro.',
    );
    expect(error.details).toEqual({ blockId: COMPOSE_IDS.character });
  });

  it('o resto pode sair: o personagem desce até o queixo encostar na borda de baixo', () => {
    expect(() => run(full(rect(0.3, 0.9, 0.2, 0.4)))).not.toThrow();
    expect(() => run(full(rect(0.3, 0.95, 0.2, 0.4)))).toThrow('rosto');
    expect(() => run(full(rect(-0.1, 0.3, 0.4, 0.4)))).toThrow('rosto');
    expect(() => run(full(rect(-0.04, 0.3, 0.4, 0.4)))).not.toThrow();
    expect(() => run(full(rect(0.8, 0.3, 0.4, 0.4)))).toThrow('rosto');
  });

  it('o limite é o do rosto, não os 25 % provisórios: com só 22,5 % da altura dentro e o rosto dentro, passa', () => {
    expect(() => run(full(rect(0.3, 0.91, 0.2, 0.4)))).not.toThrow();
  });

  it('busto e meio corpo medem o rosto no retângulo da figura cortada', () => {
    const bust = (r: SpotComposeRect) => descriptorWithCharacter('bust', r, 0.44);
    expect(() => run(bust(rect(0.1, 0.0, 0.5, 0.4)))).not.toThrow();
    expect(() => run(bust(rect(0.1, -0.05, 0.5, 0.4)))).toThrow('rosto');
    expect(() => run(bust(rect(0.1, 0.81, 0.5, 0.4)))).toThrow('rosto');
  });

  it('recorte em falha e contexto ausente: o servidor não confere o rosto', () => {
    const out = full(rect(0.3, -0.1, 0.2, 0.4));
    expect(() => run(out, characterContext({ ok: false, reason: 'NO_FIGURE' }))).not.toThrow();
    expect(() =>
      characterFaceInFrameRule(out, composeRuleContext({ character: null })),
    ).not.toThrow();
  });

  it('o personagem todo fora da peça segue com a mensagem da 56 (a regra da 56 vem antes)', () => {
    const error = refusal(() =>
      assertComposeRules(
        full(rect(0.3, -2, 0.2, 0.4)),
        composeRuleContext({ character: characterContext() }),
      ),
    );
    expect(error.code).toBe('SPOT_COMPOSE_OUT_OF_FRAME');
    expect(error.message).toBe('O personagem ficou todo fora da peça: traga-o para dentro.');
  });
});

describe('Sem teto no servidor (requisito "Tamanho", cenário "Teto do controle")', () => {
  it.each([0.9, 1.2])(
    'a lista inteira de regras aceita um personagem inteiro de rect.h %s, com o rosto dentro (o teto é só do controle)',
    (h) => {
      const descriptor = descriptorWithCharacter('full', rect(0.3, 0, 0.2, h));
      expect(() =>
        assertComposeRules(descriptor, composeRuleContext({ character: characterContext() })),
      ).not.toThrow();
    },
  );
});
