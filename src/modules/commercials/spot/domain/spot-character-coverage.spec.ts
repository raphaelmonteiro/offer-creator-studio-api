import { characterCoversOf } from './spot-character-coverage';
import {
  ARMS_LOW,
  card,
  coveredOf,
  footerAddressAt,
  logo,
  Mutation,
  rect,
  scene,
  SQUARE,
} from './spot-character-coverage.testutil';
import { characterContext, FARMER_MASK, readyCutout } from './spot-character-rules.testutil';
import { COMPOSE_IDS, composeBlock } from './spot-compose-descriptor.testutil';

/** O card 3 em y de 0,2 a 0,5: foto no card inteiro, nome em 0,335 a 0,41 e preço em 0,41 a 0,5. */
const putCard3: Mutation = (d) => (card(d, 3).rect = rect(0.15, 0.2, 0.3, 0.3));

describe('characterCoversOf: o que a silhueta cobre', () => {
  it('a base do personagem em cima do preço do card 3 cobre o preço e a foto, não o nome, com o texto do guarda de hoje', () => {
    const d = scene(rect(0.1, 0.51, 0.4, 0.3), putCard3);
    const covers = characterCoversOf(d, characterContext(readyCutout(SQUARE)));
    expect(covers).toEqual([
      {
        blockId: COMPOSE_IDS.offers,
        elementId: `${COMPOSE_IDS.card(3)}:price`,
        kind: 'price',
        message: 'O personagem está cobrindo o preço da oferta 3. Arraste-o para outro canto.',
      },
      {
        blockId: COMPOSE_IDS.offers,
        elementId: `${COMPOSE_IDS.card(3)}:photo`,
        kind: 'photo',
        message: 'O personagem está cobrindo a foto da oferta 3. Arraste-o para outro canto.',
      },
    ]);
  });

  it.each<[string, number, boolean]>([
    ['1 %: cobre (dentro da folga de 2 %)', 0.49, true],
    ['1,2 %: cobre (dentro da folga de 2 %)', 0.488, true],
    ['3 %: não cobre', 0.47, false],
  ])('o logo do cabeçalho a %s da silhueta', (_name, width, covered) => {
    const d = scene(rect(0.1, 0.45, width, 0.3), (descriptor) => {
      composeBlock(descriptor, 'header').visible = true;
      logo(descriptor).rect = rect(0.6, 0.5, 0.1, 0.05);
    });
    expect(coveredOf(d)).toEqual(covered ? [['logo', COMPOSE_IDS.logo]] : []);
  });

  it('o texto do rodapé a 1 % cobre, e a 3 % não (a mensagem diz "do rodapé")', () => {
    const footer = footerAddressAt(rect(0.6, 0.5, 0.2, 0.03));
    const near = characterCoversOf(
      scene(rect(0.1, 0.45, 0.49, 0.3), footer),
      characterContext(readyCutout(SQUARE)),
    );
    expect(near).toEqual([
      expect.objectContaining({
        kind: 'text',
        blockId: COMPOSE_IDS.footer,
        message: 'O personagem está cobrindo o texto do rodapé. Arraste-o para outro canto.',
      }),
    ]);
    expect(coveredOf(scene(rect(0.1, 0.45, 0.47, 0.3), footer))).toEqual([]);
  });

  it('o retângulo sobre o nome, sem pixel de silhueta a 2 % dele, não cobre (a caixa não é a silhueta)', () => {
    // A figura do teste tem o canto de cima à esquerda vazio (a cabeça começa em 20 % da largura).
    const corner: Mutation = (descriptor) => {
      composeBlock(descriptor, 'header').visible = true;
      logo(descriptor).rect = rect(0.2, 0.42, 0.03, 0.04);
    };
    const character = rect(0.2, 0.4, 0.4, 0.5);
    expect(coveredOf(scene(character, corner), FARMER_MASK)).toEqual([]);
    // O mesmo lugar com a figura toda opaca cobre: o que decide é o alfa, não o retângulo.
    expect(coveredOf(scene(character, corner), SQUARE)).toEqual([['logo', COMPOSE_IDS.logo]]);
  });

  it('o personagem atrás do bloco (z menor) não cobre, e na frente cobre', () => {
    const behind = scene(rect(0.1, 0.51, 0.4, 0.3), (d) => {
      putCard3(d);
      composeBlock(d, 'character').z = 1;
    });
    expect(coveredOf(behind)).toEqual([]);
    expect(coveredOf(scene(rect(0.1, 0.51, 0.4, 0.3), putCard3)).length).toBeGreaterThan(0);
  });

  it('o personagem entre o topo e as ofertas cobre o topo (z maior) e não as ofertas (z maior que o dele)', () => {
    const d = scene(rect(0, 0, 1, 1), (descriptor) => {
      composeBlock(descriptor, 'header').visible = true;
      composeBlock(descriptor, 'character').z = 1.5;
    });
    const ids = coveredOf(d).map(([, id]) => id);
    expect(ids).toEqual(expect.arrayContaining([COMPOSE_IDS.logo, COMPOSE_IDS.slogan]));
    expect(ids.some((id) => id.includes(':'))).toBe(false);
  });

  describe('bloco ou elemento escondido', () => {
    /** O logo do topo e o card 1, os dois sob o personagem; `hide` esconde um deles. */
    const covered = (hide: Mutation) =>
      coveredOf(
        scene(rect(0.1, 0.1, 0.5, 0.5), (descriptor) => {
          composeBlock(descriptor, 'header').visible = true;
          composeBlock(descriptor, 'header').elements[1].visible = false;
          logo(descriptor).rect = rect(0.2, 0.2, 0.1, 0.05);
          card(descriptor, 1).rect = rect(0.3, 0.3, 0.2, 0.2);
          hide(descriptor);
        }),
      ).map(([, id]) => id);

    it('com os dois visíveis, o logo e o card 1 são cobertos', () => {
      expect(covered(() => undefined)).toEqual([
        `${COMPOSE_IDS.card(1)}:price`,
        `${COMPOSE_IDS.card(1)}:name`,
        `${COMPOSE_IDS.card(1)}:photo`,
        COMPOSE_IDS.logo,
      ]);
    });

    it('o bloco do topo escondido tira o logo, e o logo escondido também', () => {
      expect(covered((d) => (composeBlock(d, 'header').visible = false))).not.toContain(
        COMPOSE_IDS.logo,
      );
      expect(covered((d) => (logo(d).visible = false))).not.toContain(COMPOSE_IDS.logo);
    });

    it('o bloco de ofertas escondido tira os cards e deixa o logo', () => {
      const ids = covered((d) => (composeBlock(d, 'offers').visible = false));
      expect(ids).toEqual([COMPOSE_IDS.logo]);
    });
  });

  it('o personagem escondido não cobre nada', () => {
    const d = scene(rect(0, 0, 1, 1), (descriptor) => {
      composeBlock(descriptor, 'character').visible = false;
    });
    expect(coveredOf(d)).toEqual([]);
  });

  it('a parte da silhueta fora do quadro não conta', () => {
    const edge: Mutation = (d) => {
      composeBlock(d, 'header').visible = true;
      logo(d).rect = rect(0, 0.4, 0.05, 0.05);
    };
    // A figura toda (de -0,3 a 0) fica fora da peça: a folga do logo entra na peça só por dentro.
    expect(coveredOf(scene(rect(-0.3, 0.3, 0.3, 0.3), edge))).toEqual([]);
    // Passando 1 % para dentro da peça, cobre.
    expect(coveredOf(scene(rect(-0.29, 0.3, 0.3, 0.3), edge))).toEqual([
      ['logo', COMPOSE_IDS.logo],
    ]);
  });

  it('com tudo coberto, a ordem é preço, nome, foto, logo, texto, e "da oferta N" é a posição do card', () => {
    const d = scene(rect(0, 0, 1, 1), (descriptor) => {
      composeBlock(descriptor, 'header').visible = true;
      composeBlock(descriptor, 'footer').visible = true;
      composeBlock(descriptor, 'offers').cards = composeBlock(descriptor, 'offers').cards.slice(
        0,
        2,
      );
      composeBlock(descriptor, 'offers').cards.forEach((c) => (c.rect = rect(0.3, 0.3, 0.2, 0.2)));
    });
    const covers = characterCoversOf(d, characterContext(readyCutout(SQUARE)));
    expect(covers.map((cover) => cover.kind)).toEqual([
      'price',
      'price',
      'name',
      'name',
      'photo',
      'photo',
      'logo',
      'text',
      'text',
      'text',
    ]);
    expect(covers.slice(0, 2).map((cover) => cover.message)).toEqual([
      'O personagem está cobrindo o preço da oferta 1. Arraste-o para outro canto.',
      'O personagem está cobrindo o preço da oferta 2. Arraste-o para outro canto.',
    ]);
    expect(covers.slice(6).map((cover) => cover.message)).toEqual([
      'O personagem está cobrindo o logo do cabeçalho. Arraste-o para outro canto.',
      'O personagem está cobrindo o texto do cabeçalho. Arraste-o para outro canto.',
      'O personagem está cobrindo o texto do rodapé. Arraste-o para outro canto.',
      'O personagem está cobrindo o texto do rodapé. Arraste-o para outro canto.',
    ]);
  });

  it('sem contexto do personagem ou com o recorte em falha, não há cobertura a calcular', () => {
    const d = scene(rect(0, 0, 1, 1));
    expect(characterCoversOf(d, null)).toEqual([]);
    expect(characterCoversOf(d, undefined)).toEqual([]);
    expect(characterCoversOf(d, characterContext({ ok: false, reason: 'NO_FIGURE' }))).toEqual([]);
  });
});

describe('characterCoversOf: a figura cortada na linha e o retângulo', () => {
  const leftCorner: Mutation = (d) => {
    composeBlock(d, 'header').visible = true;
    logo(d).rect = rect(0.3, 0.31, 0.03, 0.04);
  };
  const character = rect(0.3, 0.3, 0.2, 0.4);

  it('inteira, o canto vazio de cima não cobre; no busto (corte em 0,4) a figura cortada enche o retângulo e cobre', () => {
    expect(coveredOf(scene(character, leftCorner, 'full'), ARMS_LOW)).toEqual([]);
    expect(coveredOf(scene(character, leftCorner, 'bust', 0.4), ARMS_LOW)).toEqual([
      ['logo', COMPOSE_IDS.logo],
    ]);
  });

  it('o corte tira o que está abaixo da linha: a base do retângulo é a linha, não o pé da figura', () => {
    const below: Mutation = (d) => {
      composeBlock(d, 'header').visible = true;
      logo(d).rect = rect(0.3, 0.75, 0.05, 0.03);
    };
    // 0,05 abaixo da linha do corte (0,3 + 0,4): fora da folga de 2 %.
    expect(coveredOf(scene(character, below, 'bust', 0.4), SQUARE)).toEqual([]);
  });

  it('cortado na borda: a figura inteira escala ao retângulo e a parte fora do quadro não conta', () => {
    const bottom = footerAddressAt(rect(0.3, 0.9, 0.1, 0.05));
    expect(coveredOf(scene(rect(0.2, 0.5, 0.4, 0.7), bottom, 'edge_cut'))).toEqual([
      ['text', COMPOSE_IDS.address],
    ]);
  });
});
