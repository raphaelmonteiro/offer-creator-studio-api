import { assertCharacterUncovered } from './spot-character-coverage';
import {
  card,
  footerAddressAt,
  Mutation,
  rect,
  scene,
  SQUARE,
} from './spot-character-coverage.testutil';
import { characterContext, readyCutout } from './spot-character-rules.testutil';
import type { SpotComposeDescriptor } from './spot-compose-descriptor';
import { COMPOSE_IDS, composeBlock } from './spot-compose-descriptor.testutil';
import { SpotRuleError } from './spot-errors';

describe('assertCharacterUncovered (criação e fluxo do spot composto)', () => {
  /** A recusa lançada pela conferência (`null` quando passa). */
  function refusal(d: SpotComposeDescriptor, character = characterContext(readyCutout(SQUARE))) {
    try {
      assertCharacterUncovered(d, character);
      return null;
    } catch (err) {
      if (!(err instanceof SpotRuleError)) throw err;
      return { code: err.code, message: err.message, details: err.details };
    }
  }
  const overPrice: Mutation = (d) => (card(d, 2).rect = rect(0.15, 0.2, 0.3, 0.3));

  it('o preço do card 2 coberto lança SPOT_REGION_INVALID com a mensagem e os elementos', () => {
    expect(refusal(scene(rect(0.1, 0.51, 0.4, 0.3), overPrice))).toEqual({
      code: 'SPOT_REGION_INVALID',
      message: 'O personagem está cobrindo o preço da oferta 2. Arraste-o para outro canto.',
      details: {
        reason: 'CHARACTER_COVERS',
        blocks: [
          { blockId: COMPOSE_IDS.offers, elementId: `${COMPOSE_IDS.card(2)}:price`, kind: 'price' },
          { blockId: COMPOSE_IDS.offers, elementId: `${COMPOSE_IDS.card(2)}:photo`, kind: 'photo' },
        ],
      },
    });
  });

  it('o nome e o preço cobertos: a mensagem é a do preço e blocks traz todos os elementos (PV-5: a foto é o card inteiro)', () => {
    const d = scene(rect(0.1, 0.4, 0.4, 0.3), overPrice);
    const result = refusal(d);
    expect(result.message).toContain('o preço da oferta 2');
    expect((result.details.blocks as Array<{ kind: string }>).map((b) => b.kind)).toEqual([
      'price',
      'name',
      'photo',
    ]);
  });

  it('o texto do rodapé a 3 %, onde a janela de hoje recusaria, passa', () => {
    const d = scene(rect(0.1, 0.45, 0.47, 0.3), footerAddressAt(rect(0.6, 0.5, 0.2, 0.03)));
    expect(refusal(d)).toBeNull();
  });

  it('peça livre passa', () => {
    expect(refusal(scene(rect(0.1, 0.51, 0.4, 0.3)))).toBeNull();
  });

  it('o recorte em falha lança SPOT_CHARACTER_CUTOUT_FAILED antes de olhar a cobertura', () => {
    const d = scene(rect(0, 0, 1, 1), (descriptor) => {
      composeBlock(descriptor, 'header').visible = true;
    });
    expect(
      refusal(d, characterContext({ ok: false, reason: 'BODY_TILE_BORDER_NOT_UNIFORM' })),
    ).toEqual({
      code: 'SPOT_CHARACTER_CUTOUT_FAILED',
      message: 'Não foi possível recortar o personagem para compor sobre a arte.',
      details: { reason: 'BODY_TILE_BORDER_NOT_UNIFORM' },
    });
  });

  it('o personagem escondido, o contexto nulo e a peça sem personagem não lançam, nem com o recorte em falha', () => {
    const covering = (mutate: Mutation = () => undefined) =>
      scene(rect(0, 0, 1, 1), (descriptor) => {
        composeBlock(descriptor, 'header').visible = true;
        mutate(descriptor);
      });
    const hidden = covering((d) => (composeBlock(d, 'character').visible = false));
    expect(refusal(hidden)).toBeNull();
    expect(refusal(hidden, characterContext({ ok: false, reason: 'NO_FIGURE' }))).toBeNull();
    expect(refusal(covering(), null)).toBeNull();
    const without = covering();
    without.blocks = without.blocks.filter((block) => block.type !== 'character');
    expect(refusal(without)).toBeNull();
  });
});
