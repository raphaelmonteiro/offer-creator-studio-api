import { SpotRuleError } from './spot-errors';
import {
  COMPOSE_IDS,
  composeBlock,
  composeDescriptorFixture,
} from './spot-compose-descriptor.testutil';
import { SpotComposeDescriptor } from './spot-compose-descriptor';
import { assertComposeRules, SPOT_COMPOSE_DOCUMENT_RULES } from './spot-compose-document-rules';
import {
  characterCutOnFaceRule,
  characterFaceInFrameRule,
  characterMinSizeRule,
} from './spot-character-rules';
import { backgroundsLimitRule } from './spot-compose-rules-background';
import { characterSizeRule, frameRule, logoSizeRule } from './spot-compose-rules-geometry';
import { offerNameRule, offerPriceRule, originalPriceRule } from './spot-compose-rules-offers';
import { speechPriceRule } from './spot-compose-rules-speech';
import { composeConfigFixture, composeRuleContext } from './spot-compose-rules.testutil';
import type { SpotComposeDocumentRuleContext } from './spot-compose-rule-context';

type Mutation = (descriptor: SpotComposeDescriptor) => void;

interface Refusal {
  code: string;
  message: string;
  details: Record<string, unknown>;
}

/** O descritor de teste mudado por `mutate`; devolve a recusa 422 das regras (`null` quando passa). */
function refusal(
  mutate: Mutation,
  ctx: SpotComposeDocumentRuleContext = composeRuleContext(),
): Refusal | null {
  const descriptor = composeDescriptorFixture();
  mutate(descriptor);
  try {
    assertComposeRules(descriptor, ctx);
    return null;
  } catch (err) {
    if (!(err instanceof SpotRuleError)) throw err;
    return { code: err.code, message: err.message, details: err.details };
  }
}

const header = (d: SpotComposeDescriptor) => composeBlock(d, 'header');
const footer = (d: SpotComposeDescriptor) => composeBlock(d, 'footer');
const offers = (d: SpotComposeDescriptor) => composeBlock(d, 'offers');
const background = (d: SpotComposeDescriptor) => composeBlock(d, 'background');
const character = (d: SpotComposeDescriptor) => composeBlock(d, 'character');
const ids = (count: number): string[] =>
  Array.from({ length: count }, (_, i) => COMPOSE_IDS.image(i + 1));

/** As regras da change 56, na ordem de execução. */
const RULES_56 = [
  backgroundsLimitRule,
  logoSizeRule,
  characterSizeRule,
  frameRule,
  offerPriceRule,
  offerNameRule,
  originalPriceRule,
  speechPriceRule,
];
/** As da change 61, na ordem de `design.md`, depois das da 56. */
const RULES_61 = [characterMinSizeRule, characterCutOnFaceRule, characterFaceInFrameRule];

describe('SPOT_COMPOSE_DOCUMENT_RULES (422)', () => {
  it('o descritor de teste passa em todas as regras', () => {
    expect(refusal(() => undefined)).toBeNull();
  });

  it('as regras da 56 e da 61 estão na lista, na ordem de design.md, qualquer que seja o tamanho dela (as das changes 58 a 60 entram entre elas)', () => {
    const known = [...RULES_56, ...RULES_61];
    const present = SPOT_COMPOSE_DOCUMENT_RULES.filter((rule) => known.includes(rule));
    // um índice por regra conhecida na ordem da lista: sair ou trocar de lugar muda o resultado
    expect(present.map((rule) => known.indexOf(rule))).toEqual(known.map((_rule, i) => i));
  });

  it('com mais de uma violação, a primeira da lista responde (o preço antes do nome)', () => {
    const result = refusal((d) => {
      offers(d).cards[0].name = '';
      offers(d).cards[0].price = '0';
    });
    expect(result.code).toBe('SPOT_OFFER_PRICE_UNREADABLE');
  });
});

describe('fundos gerados (SPOT_COMPOSE_BACKGROUNDS_LIMIT)', () => {
  const withIds =
    (generated: string[]): Mutation =>
    (d) => {
      background(d).ai.generatedIds = generated;
    };
  const savedWith = (generated: string[]): SpotComposeDescriptor => {
    const saved = composeDescriptorFixture();
    background(saved).ai.generatedIds = generated;
    return saved;
  };

  it('4 fundos passam e o quinto recusa, com max e count, sem descritor salvo', () => {
    expect(refusal(withIds(ids(4)))).toBeNull();
    expect(refusal(withIds(ids(5)))).toMatchObject({
      code: 'SPOT_COMPOSE_BACKGROUNDS_LIMIT',
      message: 'A peça guarda no máximo 4 fundos gerados.',
      details: { max: 4, count: 5 },
    });
  });

  it('o limite vem da configuração', () => {
    const ctx = composeRuleContext({ config: composeConfigFixture({ aiBackgroundsMax: 2 }) });
    expect(refusal(withIds(ids(3)), ctx).details).toEqual({ max: 2, count: 3 });
    expect(refusal(withIds(ids(2)), ctx)).toBeNull();
  });

  it('com descritor salvo, só o id novo além do limite recusa (a configuração baixou depois)', () => {
    const ctx = composeRuleContext({ saved: savedWith(ids(5)) });
    expect(refusal(withIds(ids(5)), ctx)).toBeNull();
    expect(refusal(withIds(ids(4)), ctx)).toBeNull();
    expect(refusal(withIds([...ids(4), COMPOSE_IDS.image(9)]), ctx).code).toBe(
      'SPOT_COMPOSE_BACKGROUNDS_LIMIT',
    );
  });
});

describe('logo e personagem: tamanho mínimo', () => {
  const logoWidth =
    (w: number): Mutation =>
    (d) => {
      header(d).elements[0].rect.w = w;
    };

  it('o logo de 20% da largura passa e o de 19% recusa, com os ids e o mínimo', () => {
    expect(refusal(logoWidth(0.2))).toBeNull();
    expect(refusal(logoWidth(0.19))).toMatchObject({
      code: 'SPOT_COMPOSE_LOGO_TOO_SMALL',
      message: 'O menor tamanho é 20% da largura, para o logo continuar legível.',
      details: { blockId: COMPOSE_IDS.header, elementId: COMPOSE_IDS.logo, minPct: 20 },
    });
  });

  it('o mínimo do logo vem da configuração', () => {
    const ctx = composeRuleContext({ config: composeConfigFixture({ logoMinWidthPct: 40 }) });
    expect(refusal(logoWidth(0.35), ctx).details).toMatchObject({ minPct: 40 });
  });

  it('o personagem inteiro de 18% da altura passa e o de 17,9% recusa', () => {
    const height =
      (h: number): Mutation =>
      (d) => {
        character(d).rect.h = h;
      };
    expect(refusal(height(0.18))).toBeNull();
    expect(refusal(height(0.179))).toMatchObject({
      code: 'SPOT_COMPOSE_CHARACTER_TOO_SMALL',
      details: { blockId: COMPOSE_IDS.character, minPct: 18 },
    });
  });

  it('os outros enquadramentos não têm mínimo aqui (as regras deles são da change 61)', () => {
    const small: Mutation = (d) => {
      character(d).framing = 'bust';
      character(d).rect.h = 0.05;
    };
    expect(refusal(small)).toBeNull();
  });
});

describe('dentro do quadro (SPOT_COMPOSE_OUT_OF_FRAME)', () => {
  it.each<[string, Mutation, string | null]>([
    [
      'elemento que termina em 1,001 (dentro da tolerância)',
      (d) => Object.assign(footer(d).elements[0].rect, { x: 0.401, w: 0.6 }),
      null,
    ],
    [
      'elemento que passa de 1,001',
      (d) => Object.assign(footer(d).elements[0].rect, { x: 0.4015, w: 0.6 }),
      COMPOSE_IDS.address,
    ],
    [
      'elemento com x em -0,0011',
      (d) => (header(d).elements[1].rect.x = -0.0011),
      COMPOSE_IDS.slogan,
    ],
    [
      'card que passa da borda de baixo',
      (d) => (offers(d).cards[5].rect.y = 0.9),
      COMPOSE_IDS.card(6),
    ],
    [
      'card que passa da borda da direita',
      (d) => (offers(d).cards[1].rect.x = 0.6),
      COMPOSE_IDS.card(2),
    ],
  ])('%s', (_name, mutate, elementId) => {
    const result = refusal(mutate);
    if (elementId === null) {
      expect(result).toBeNull();
      return;
    }
    expect(result).toMatchObject({
      code: 'SPOT_COMPOSE_OUT_OF_FRAME',
      message: 'Este elemento passa da borda da peça: traga-o para dentro.',
      details: { elementId },
    });
  });

  it('o personagem pode passar da borda se tiver parte dentro, e todo fora recusa com a mensagem dele', () => {
    const partly: Mutation = (d) => Object.assign(character(d).rect, { x: -0.1, y: 0.9 });
    const gone: Mutation = (d) => Object.assign(character(d).rect, { x: 1, y: 0.5 });
    expect(refusal(partly)).toBeNull();
    expect(refusal(gone)).toMatchObject({
      code: 'SPOT_COMPOSE_OUT_OF_FRAME',
      message: 'O personagem ficou todo fora da peça: traga-o para dentro.',
      details: { blockId: COMPOSE_IDS.character, elementId: null },
    });
  });
});

describe('cards: preço, nome e preço "de"', () => {
  it.each(['0', '0,00', 'abc', '', '12345', '1,234', '-3'])(
    'o preço "%s" recusa com o card',
    (price) => {
      expect(refusal((d) => (offers(d).cards[2].price = price))).toMatchObject({
        code: 'SPOT_OFFER_PRICE_UNREADABLE',
        message:
          'O preço de "Frango Assado" não é válido. Use um valor maior que zero, como 24,90.',
        details: { blockId: COMPOSE_IDS.offers, cardId: COMPOSE_IDS.card(3), field: 'price' },
      });
    },
  );

  it.each(['24,90', '24.9', '24', '0,79', '1234'])('o preço "%s" passa', (price) => {
    expect(refusal((d) => (offers(d).cards[2].price = price))).toBeNull();
  });

  it('o preço "de" ilegível recusa no campo originalPrice', () => {
    expect(refusal((d) => (offers(d).cards[0].originalPrice = 'xx')).details).toMatchObject({
      cardId: COMPOSE_IDS.card(1),
      field: 'originalPrice',
    });
  });

  it.each(['', '  ', 'IMG_20231202_0931.jpg', '12345678', 'a'])('o nome "%s" recusa', (name) => {
    expect(refusal((d) => (offers(d).cards[3].name = name))).toMatchObject({
      code: 'SPOT_OFFER_NAME_UNREADABLE',
      message: 'Um card está sem nome. Escreva o nome do produto.',
      details: { blockId: COMPOSE_IDS.offers, cardId: COMPOSE_IDS.card(4), field: 'name' },
    });
  });

  it.each(['18,90', '10,00', '5,00'])(
    'o preço "de" %s, igual ou menor que o "por" (18,90), recusa',
    (original) => {
      expect(refusal((d) => (offers(d).cards[0].originalPrice = original))).toMatchObject({
        code: 'SPOT_COMPOSE_ORIGINAL_PRICE_INVALID',
        message: 'O preço "de" de "Papel Higiênico 12 rolos" tem de ser maior que o preço "por".',
        details: { cardId: COMPOSE_IDS.card(1), field: 'originalPrice' },
      });
    },
  );

  it('o preço "de" maior passa, e sem preço "de" nada se confere', () => {
    expect(refusal((d) => (offers(d).cards[0].originalPrice = '18,91'))).toBeNull();
    expect(refusal((d) => (offers(d).cards[0].originalPrice = null))).toBeNull();
  });
});

describe('abertura e fechamento sem preço (SPOT_TEXT_HAS_PRICE)', () => {
  it.each<['opening' | 'closing', string, string]>([
    ['opening', 'Hoje o arroz sai por R$ 24,90!', 'R$ 24,90'],
    ['closing', 'Leve já, é só 5 reais', 'reais'],
  ])('o %s com preço recusa', (field, text, match) => {
    expect(refusal((d) => (d.speech[field].text = text))).toMatchObject({
      code: 'SPOT_TEXT_HAS_PRICE',
      details: { field, match },
    });
  });

  it('o texto vazio e o de hoje (sem preço) passam', () => {
    expect(refusal((d) => (d.speech.opening.text = ''))).toBeNull();
  });
});
