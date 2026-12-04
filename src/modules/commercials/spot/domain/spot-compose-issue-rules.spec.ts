import {
  COMPOSE_IDS,
  composeBlock,
  composeDescriptorFixture,
} from './spot-compose-descriptor.testutil';
import { SpotComposeDescriptor } from './spot-compose-descriptor';
import { composeIssuesOf, SPOT_COMPOSE_ISSUE_RULES } from './spot-compose-issue-rules';
import type { SpotComposeIssueInput } from './spot-compose-issue';
import type { SpotComposeMissingRef } from './spot-compose-missing-ref';
import { composeConfigFixture, composeIssueInput } from './spot-compose-rules.testutil';
import {
  characterCoversIssue,
  characterCutoutFailedIssue,
  cutLooseIssue,
} from './spot-character-issue-rules';
import { emptyTextIssues, headerLogoIssues } from './spot-compose-header-footer-issues';
import { characterGoneIssue, clientGoneIssue, imageGoneIssue } from './spot-compose-issues-refs';
import { backgroundGoneIssue } from './spot-compose-issues-background';
import { cardCoveredIssue } from './spot-compose-issues-covered';
import { tierCeilingIssue } from './spot-compose-issues-video';
import { durationOutOfRangeIssue } from './spot-compose-issues-speech';
import { cardsLimitIssue, spokenLimitIssue } from './spot-compose-issues-limits';
import {
  characterHiddenIssue,
  characterMissingIssue,
  offersHiddenIssue,
  spokenOfferMissingIssue,
} from './spot-compose-issues-presence';
import { presetUnavailableIssue, tierUnavailableIssue } from './spot-compose-issues-setup';

type Mutation = (descriptor: SpotComposeDescriptor) => void;

/** As pendências do descritor de teste mudado por `mutate`, com o resto da entrada em `input`. */
function issuesOf(mutate: Mutation, input: Partial<SpotComposeIssueInput> = {}) {
  const document = composeDescriptorFixture();
  mutate(document);
  return composeIssuesOf(composeIssueInput({ document, ...input }));
}

const offers = (d: SpotComposeDescriptor) => composeBlock(d, 'offers');
const nothing: Mutation = () => undefined;

/** As regras da change 56, na ordem das pendências da resposta. */
const RULES_56 = [
  characterMissingIssue,
  spokenOfferMissingIssue,
  characterHiddenIssue,
  offersHiddenIssue,
  imageGoneIssue,
  clientGoneIssue,
  characterGoneIssue,
  tierUnavailableIssue,
  presetUnavailableIssue,
  cardsLimitIssue,
  spokenLimitIssue,
];
/** A da change 58 (fundo gerado que sumiu). */
const RULES_58 = [backgroundGoneIssue];
/** As da change 59 (logo do topo e textos vazios). */
const RULES_59 = [headerLogoIssues, emptyTextIssues];
/** As da change 60 (duração da fala e card coberto). */
const RULES_60 = [durationOutOfRangeIssue, cardCoveredIssue];
/** As da change 61, no fim da lista, na ordem das tasks. */
const RULES_61 = [cutLooseIssue, characterCoversIssue, characterCutoutFailedIssue];
/** A da change 62 (teto da qualidade), no fim da lista. */
const RULES_62 = [tierCeilingIssue];

describe('SPOT_COMPOSE_ISSUE_RULES', () => {
  it('o descritor de teste não tem pendência', () => {
    expect(composeIssuesOf(composeIssueInput())).toEqual({ issues: [], canCreate: true });
  });

  it('a lista tem as regras das changes 56, 58, 59, 60, 61 e 62, cada uma uma vez, na ordem das pendências da resposta', () => {
    // as da 59 entram depois da pendência do cliente (6.ª da 56); as da 58, da 60, da 61 e da 62 entram no fim, nessa ordem
    const expected = [
      ...RULES_56.slice(0, 6),
      ...RULES_59,
      ...RULES_56.slice(6),
      ...RULES_58,
      ...RULES_60,
      ...RULES_61,
      ...RULES_62,
    ];
    expect(SPOT_COMPOSE_ISSUE_RULES).toEqual(expected);
  });

  it('falta o personagem (parte 5)', () => {
    const { issues, canCreate } = issuesOf((d) => d.blocks.splice(4, 1));
    expect(issues).toEqual([
      {
        code: 'SPOT_COMPOSE_CHARACTER_MISSING',
        part: 5,
        blockId: null,
        elementId: null,
        field: null,
        message: 'Falta o personagem',
        blocksCreate: true,
      },
    ]);
    expect(canCreate).toBe(false);
  });

  it.each<[string, Mutation]>([
    ['cards vazio', (d) => (offers(d).cards = [])],
    ['todos "só na tela"', (d) => offers(d).cards.forEach((card) => (card.spokenOrder = null))],
  ])('falta oferta falada: %s', (_name, mutate) => {
    expect(issuesOf(mutate).issues).toEqual([
      expect.objectContaining({
        code: 'SPOT_COMPOSE_SPOKEN_OFFER_MISSING',
        part: 3,
        blockId: COMPOSE_IDS.offers,
        message: 'Falta pelo menos 1 oferta falada',
      }),
    ]);
  });

  it('sem o bloco de ofertas, falta oferta falada e o bloco vai como null', () => {
    const { issues } = issuesOf((d) => d.blocks.splice(2, 1));
    expect(issues).toEqual([
      expect.objectContaining({ code: 'SPOT_COMPOSE_SPOKEN_OFFER_MISSING', blockId: null }),
    ]);
  });

  it('personagem e ofertas escondidos, cada um com o seu bloco', () => {
    const { issues, canCreate } = issuesOf((d) => {
      composeBlock(d, 'character').visible = false;
      offers(d).visible = false;
    });
    expect(issues).toEqual([
      expect.objectContaining({
        code: 'SPOT_COMPOSE_CHARACTER_HIDDEN',
        part: 5,
        blockId: COMPOSE_IDS.character,
        message: 'O personagem está escondido. Mostre o personagem para criar o vídeo.',
      }),
      expect.objectContaining({
        code: 'SPOT_COMPOSE_OFFERS_HIDDEN',
        part: 3,
        blockId: COMPOSE_IDS.offers,
        message: 'As ofertas estão escondidas. Mostre as ofertas para criar o vídeo.',
      }),
    ]);
    expect(canCreate).toBe(false);
  });
});

describe('referências que sumiram (missingRefs → ..._GONE)', () => {
  const ref = (fields: Partial<SpotComposeMissingRef>): SpotComposeMissingRef => ({
    kind: 'gallery_image',
    id: COMPOSE_IDS.image(1),
    blockId: null,
    elementId: null,
    notFound: { code: 'X', message: 'x' },
    ...fields,
  });

  it('foto apagada: a mensagem leva o nome do card, e o card é o elementId', () => {
    const { issues } = issuesOf(nothing, {
      missingRefs: [ref({ blockId: COMPOSE_IDS.offers, elementId: COMPOSE_IDS.card(3) })],
    });
    expect(issues).toEqual([
      {
        code: 'SPOT_COMPOSE_IMAGE_GONE',
        part: 3,
        blockId: COMPOSE_IDS.offers,
        elementId: COMPOSE_IDS.card(3),
        field: null,
        message: 'A foto de "Frango Assado" não existe mais. Troque a foto.',
        blocksCreate: true,
      },
    ]);
  });

  it('cliente apagado (parte 2, no logo) e kit apagado (parte 5)', () => {
    const { issues, canCreate } = issuesOf(nothing, {
      missingRefs: [
        ref({ kind: 'client', blockId: COMPOSE_IDS.header, elementId: COMPOSE_IDS.logo }),
        ref({ kind: 'kit', blockId: COMPOSE_IDS.character }),
      ],
    });
    expect(issues).toEqual([
      expect.objectContaining({
        code: 'SPOT_COMPOSE_CLIENT_GONE',
        part: 2,
        blockId: COMPOSE_IDS.header,
        elementId: COMPOSE_IDS.logo,
        message: 'O cliente da peça não existe mais. Escolha outro cliente.',
      }),
      expect.objectContaining({
        code: 'SPOT_COMPOSE_CHARACTER_GONE',
        part: 5,
        blockId: COMPOSE_IDS.character,
        message: 'O personagem não está mais disponível. Escolha outro personagem.',
      }),
    ]);
    expect(canCreate).toBe(false);
  });
});

describe('qualidade, gesto e limites (D-22, D-29)', () => {
  const premiumOff = composeConfigFixture({
    tiers: [
      { id: 'economico', available: true, modes: ['over_art'] },
      { id: 'premium', available: false, modes: ['over_art'] },
    ],
  });

  it('o premium sem liberação é pendência com field "tier"; o econômico liberado não', () => {
    expect(issuesOf(nothing, { tier: 'premium', config: premiumOff }).issues).toEqual([
      {
        code: 'SPOT_COMPOSE_TIER_UNAVAILABLE',
        part: null,
        blockId: null,
        elementId: null,
        field: 'tier',
        message:
          'A qualidade Premium não está liberada neste ambiente. Escolha Econômico para criar o vídeo.',
        blocksCreate: true,
      },
    ]);
    expect(issuesOf(nothing, { tier: 'economico', config: premiumOff }).issues).toEqual([]);
  });

  it('gesto fora de spot.presets é pendência com field "preset"', () => {
    const { issues } = issuesOf(nothing, { preset: 'acena' as never });
    expect(issues).toEqual([
      expect.objectContaining({
        code: 'SPOT_COMPOSE_PRESET_UNAVAILABLE',
        field: 'preset',
        message: 'O gesto salvo não existe mais. Escolha outro gesto.',
      }),
    ]);
  });

  it('mais cards que cardsMax é pendência, não erro: o limite vem da configuração', () => {
    const config = composeConfigFixture({ cardsMax: 5 });
    expect(issuesOf(nothing, { config }).issues).toEqual([
      {
        code: 'SPOT_COMPOSE_CARDS_LIMIT',
        part: 3,
        blockId: COMPOSE_IDS.offers,
        elementId: null,
        field: 'cards',
        message: 'A peça tem 6 cards, e o máximo é 5. Remova um card para criar o vídeo.',
        blocksCreate: true,
      },
    ]);
    expect(issuesOf(nothing, { config: composeConfigFixture({ cardsMax: 6 }) }).issues).toEqual([]);
  });

  it('falados além de spokenMax dão uma só pendência por bloco, no card de ordem spokenMax + 1 (PV-7)', () => {
    const config = composeConfigFixture({ spokenMax: 3 });
    // Cards na ordem inversa: a pendência segue a ordem da fala, não a posição no bloco.
    const { issues } = issuesOf((d) => offers(d).cards.reverse(), { config });
    expect(issues).toEqual([
      {
        code: 'SPOT_OFFER_COUNT_INVALID',
        part: 3,
        blockId: COMPOSE_IDS.offers,
        elementId: COMPOSE_IDS.card(4),
        field: 'spokenOrder',
        message:
          'O personagem fala no máximo 3 ofertas. Para falar esta, marque outra como "só na tela".',
        blocksCreate: true,
      },
    ]);
  });

  it('com 8 falados e máximo 6, a pendência é uma só, no card de ordem 7 (o oitavo do bloco)', () => {
    const config = composeConfigFixture({
      spokenMax: 6,
      cardsMax: 8,
      durationS: { min: 1, max: 99 },
      // o teto da qualidade fora do caminho: com 8 falados a estimativa passa de US$ 3 e a pendência do teto é da 62
      tierCeilingUsd: { economico: 99, premium: 99 },
    });
    const mutate: Mutation = (d) => {
      const { cards } = offers(d);
      cards[5].spokenOrder = 6;
      cards.push(
        {
          ...cards[0],
          id: COMPOSE_IDS.card(7),
          spokenOrder: 8,
          rect: { x: 0.06, y: 0.66, w: 0.42, h: 0.1 },
        },
        {
          ...cards[1],
          id: COMPOSE_IDS.card(8),
          spokenOrder: 7,
          rect: { x: 0.52, y: 0.66, w: 0.42, h: 0.1 },
        },
      );
    };
    const { issues } = issuesOf(mutate, { config });
    expect(issues.map((issue) => [issue.code, issue.elementId, issue.field])).toEqual([
      ['SPOT_OFFER_COUNT_INVALID', COMPOSE_IDS.card(8), 'spokenOrder'],
    ]);
  });

  it('falados dentro de spokenMax não geram a pendência', () => {
    const config = composeConfigFixture({ spokenMax: 5 });
    expect(issuesOf(nothing, { config }).issues).toEqual([]);
  });

  it('com várias pendências, a ordem é a da lista e canCreate é false', () => {
    const config = composeConfigFixture({ cardsMax: 5 });
    const { issues, canCreate } = issuesOf((d) => d.blocks.splice(4, 1), {
      config,
      preset: 'acena' as never,
    });
    expect(issues.map((issue) => issue.code)).toEqual([
      'SPOT_COMPOSE_CHARACTER_MISSING',
      'SPOT_COMPOSE_PRESET_UNAVAILABLE',
      'SPOT_COMPOSE_CARDS_LIMIT',
    ]);
    expect(canCreate).toBe(false);
  });
});
