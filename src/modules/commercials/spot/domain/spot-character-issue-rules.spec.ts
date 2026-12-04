import {
  characterContext,
  descriptorWithCharacter,
  readyCutout,
} from './spot-character-rules.testutil';
import { composeIssuesOf } from './spot-compose-issue-rules';
import { centered, maskOfSpans } from './spot-character-mask.testutil';
import { scene, rect, SQUARE, Mutation } from './spot-character-coverage.testutil';
import type { SpotComposeIssueInput } from './spot-compose-issue';
import type { SpotComposeDescriptor, SpotComposeRect } from './spot-compose-descriptor';
import { COMPOSE_IDS, composeBlock } from './spot-compose-descriptor.testutil';
import { composeIssueInput } from './spot-compose-rules.testutil';

const FAILED = characterContext({ ok: false, reason: 'BODY_TILE_BORDER_NOT_UNIFORM' });
const READY = characterContext(readyCutout(SQUARE));
/** Recorte pronto de uma figura sem nenhum pixel: nada é coberto, só a geometria da linha do corte conta. */
const NO_PIXELS = characterContext(
  readyCutout(
    maskOfSpans(
      100,
      Array.from({ length: 100 }, () => null),
    ),
  ),
);
const LOOSE_TAIL =
  'está solto no meio da peça. Encoste a linha do corte numa borda da peça ou na borda de um bloco para poder criar o vídeo.';

/** As pendências do personagem (`SPOT_COMPOSE_CUT_*` e `SPOT_COMPOSE_CHARACTER_*`) de um descritor com o contexto dado. */
function characterIssues(
  document: SpotComposeDescriptor,
  character: SpotComposeIssueInput['character'] = NO_PIXELS,
) {
  const result = composeIssuesOf(composeIssueInput({ document, character }));
  return { ...result, issues: result.issues.filter((issue) => issue.part === 5) };
}

/** Busto ou meio corpo com a base do retângulo na linha `y + h`, no meio da peça em x. */
const cut = (framing: 'bust' | 'half_body', y: number, h: number, offersRect?: SpotComposeRect) => {
  const descriptor = descriptorWithCharacter(framing, rect(0.3, y, 0.4, h), 0.44);
  if (offersRect) composeBlock(descriptor, 'offers').rect = offersRect;
  return descriptor;
};

describe('SPOT_COMPOSE_CUT_LOOSE (busto ou meio corpo solto, D-6)', () => {
  it('busto solto no meio da peça: pendência com o texto do busto, parte 5, e a criação bloqueada', () => {
    const { issues, canCreate } = characterIssues(cut('bust', 0.3, 0.2));
    expect(issues).toEqual([
      {
        code: 'SPOT_COMPOSE_CUT_LOOSE',
        part: 5,
        blockId: COMPOSE_IDS.character,
        elementId: null,
        field: null,
        message: `O busto ${LOOSE_TAIL}`,
        blocksCreate: true,
      },
    ]);
    expect(canCreate).toBe(false);
  });

  it('meio corpo solto: o mesmo texto com "O meio corpo"', () => {
    const { issues } = characterIssues(cut('half_body', 0.3, 0.2));
    expect(issues.map((issue) => issue.message)).toEqual([`O meio corpo ${LOOSE_TAIL}`]);
  });

  it.each<[string, SpotComposeRect, number]>([
    ['a borda de baixo da peça', rect(0.3, 0.6, 0.4, 0.4), 1],
    ['a borda de cima da peça', rect(0.3, -0.1, 0.4, 0.1), 0],
    ['a base dos cards', rect(0.3, 0.4, 0.4, 0.36), 0.76],
    ['o alto do rodapé', rect(0.3, 0.5, 0.4, 0.3), 0.8],
  ])('encostado em %s, sem pendência de solto', (_name, where) => {
    const descriptor = descriptorWithCharacter('bust', where, 0.44);
    composeBlock(descriptor, 'offers').rect = rect(0.04, 0.14, 0.92, 0.62);
    expect(characterIssues(descriptor).issues).toEqual([]);
  });

  it('o bloco de ofertas movido 10 % para baixo depois: o busto não anda e a pendência aparece', () => {
    const touching = cut('bust', 0.4, 0.36, rect(0.04, 0.14, 0.92, 0.62));
    expect(characterIssues(touching).issues).toEqual([]);
    const moved = cut('bust', 0.4, 0.36, rect(0.04, 0.24, 0.92, 0.62));
    expect(characterIssues(moved).issues.map((issue) => issue.code)).toEqual([
      'SPOT_COMPOSE_CUT_LOOSE',
    ]);
  });

  it('o campo cut.touches diz "encostado nos cards", mas a base está a 5 % da borda: solto pela geometria', () => {
    const descriptor = cut('bust', 0.4, 0.31, rect(0.04, 0.14, 0.92, 0.62));
    composeBlock(descriptor, 'character').cut.touches = {
      kind: 'block_edge',
      edge: 'bottom',
      blockId: COMPOSE_IDS.offers,
    };
    expect(characterIssues(descriptor).issues.map((issue) => issue.code)).toEqual([
      'SPOT_COMPOSE_CUT_LOOSE',
    ]);
  });

  it('inteiro e cortado na borda não têm linha do corte: sem pendência de solto', () => {
    for (const framing of ['full', 'edge_cut'] as const) {
      const descriptor = descriptorWithCharacter(framing, rect(0.3, 0.3, 0.2, 0.2));
      expect(characterIssues(descriptor).issues).toEqual([]);
    }
  });

  it('o personagem escondido: só a pendência de escondido da 56, nenhuma da parte 5 da 61', () => {
    const descriptor = cut('bust', 0.3, 0.2);
    composeBlock(descriptor, 'character').visible = false;
    expect(characterIssues(descriptor, FAILED).issues.map((issue) => issue.code)).toEqual([
      'SPOT_COMPOSE_CHARACTER_HIDDEN',
    ]);
  });

  it('sem contexto do personagem (kit apagado, ficha em rascunho ou carregador ausente) nada responde', () => {
    expect(characterIssues(cut('bust', 0.3, 0.2), null).issues).toEqual([]);
    // carregador ausente: a chave nem existe na entrada
    expect(composeIssuesOf(composeIssueInput({ document: cut('bust', 0.3, 0.2) })).issues).toEqual(
      [],
    );
  });

  it('com o recorte em falha só a pendência do recorte, mesmo com o busto e o meio corpo soltos (D-22)', () => {
    for (const framing of ['bust', 'half_body'] as const) {
      const { issues, canCreate } = characterIssues(cut(framing, 0.3, 0.2), FAILED);
      expect(issues.map((issue) => issue.code)).toEqual(['SPOT_COMPOSE_CHARACTER_CUTOUT_FAILED']);
      expect(canCreate).toBe(false);
    }
  });
});

describe('SPOT_COMPOSE_CHARACTER_COVERS (D-11)', () => {
  const overCard3: Mutation = (d) => {
    composeBlock(d, 'offers').cards[2].rect = rect(0.15, 0.2, 0.3, 0.3);
  };
  const covered = scene(rect(0.1, 0.51, 0.4, 0.3), overCard3);
  // (o personagem escondido do teste seguinte volta a aparecer ao fim dele)

  it('uma pendência por elemento, na ordem preço, foto, com o elemento e o texto do guarda de hoje', () => {
    const { issues, canCreate } = characterIssues(covered, READY);
    expect(issues).toEqual([
      {
        code: 'SPOT_COMPOSE_CHARACTER_COVERS',
        part: 5,
        blockId: COMPOSE_IDS.character,
        elementId: `${COMPOSE_IDS.card(3)}:price`,
        field: null,
        message: 'O personagem está cobrindo o preço da oferta 3. Arraste-o para outro canto.',
        blocksCreate: true,
      },
      expect.objectContaining({
        elementId: `${COMPOSE_IDS.card(3)}:photo`,
        message: 'O personagem está cobrindo a foto da oferta 3. Arraste-o para outro canto.',
      }),
    ]);
    expect(canCreate).toBe(false);
  });

  it('o personagem escondido: a regra não roda', () => {
    composeBlock(covered, 'character').visible = false;
    expect(characterIssues(covered, READY).issues.map((issue) => issue.code)).toEqual([
      'SPOT_COMPOSE_CHARACTER_HIDDEN',
    ]);
    composeBlock(covered, 'character').visible = true;
  });

  it('com o recorte em falha só a pendência do recorte aparece', () => {
    expect(characterIssues(covered, FAILED).issues.map((issue) => issue.code)).toEqual([
      'SPOT_COMPOSE_CHARACTER_CUTOUT_FAILED',
    ]);
  });

  it('sem contexto, não responde', () => {
    expect(characterIssues(covered, null).issues).toEqual([]);
  });
});

describe('SPOT_COMPOSE_CHARACTER_CUTOUT_FAILED (D-12)', () => {
  it('o recorte que falhou vira pendência da parte 5 com o texto da tela, e bloqueia a criação', () => {
    const { issues, canCreate } = characterIssues(scene(rect(0.1, 0.51, 0.4, 0.3)), FAILED);
    expect(issues).toEqual([
      {
        code: 'SPOT_COMPOSE_CHARACTER_CUTOUT_FAILED',
        part: 5,
        blockId: COMPOSE_IDS.character,
        elementId: null,
        field: null,
        message:
          'Não foi possível recortar o personagem para compor sobre a arte. Troque o personagem ou refaça a vista mestre na ficha dele.',
        blocksCreate: true,
      },
    ]);
    expect(canCreate).toBe(false);
  });

  it('recorte que deu certo e peça sem cobertura nem corte solto: sem pendência da 61', () => {
    const free = descriptorWithCharacter('full', rect(0.4, 0.51, 0.2, 0.2));
    expect(characterIssues(free).issues).toEqual([]);
  });

  it('a figura de teste enche o quadrado, sem importar a máscara de outra forma', () => {
    expect(maskOfSpans(2, centered(2, 2, 2)).data).toEqual(new Uint8Array([255, 255, 255, 255]));
  });
});
