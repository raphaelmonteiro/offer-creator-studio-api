import {
  COMPOSE_IDS,
  composeBlock,
  composeDescriptorFixture,
  composeTextElement,
} from './spot-compose-descriptor.testutil';
import type { SpotComposeDescriptor } from './spot-compose-descriptor';
import type { SpotComposeIssueInput } from './spot-compose-issue';
import { emptyTextIssues, headerLogoIssues } from './spot-compose-header-footer-issues';
import { composeIssuesOf, SPOT_COMPOSE_ISSUE_RULES } from './spot-compose-issue-rules';
import { characterGoneIssue, clientGoneIssue } from './spot-compose-issues-refs';
import { composeIssueInput } from './spot-compose-rules.testutil';

type Mutation = (descriptor: SpotComposeDescriptor) => void;

function inputOf(
  mutate: Mutation,
  over: Partial<SpotComposeIssueInput> = {},
): SpotComposeIssueInput {
  const document = composeDescriptorFixture();
  mutate(document);
  return composeIssueInput({ document, ...over });
}

const header = (d: SpotComposeDescriptor) => composeBlock(d, 'header');
const footer = (d: SpotComposeDescriptor) => composeBlock(d, 'footer');
const nothing: Mutation = () => undefined;
const withoutClientId: Mutation = (d) => (d.clientId = null);
const noLogo = { client: { id: COMPOSE_IDS.client, hasLogo: false } };

describe('headerLogoIssues (D-6)', () => {
  it('peça sem cliente com o logo visível: SPOT_COMPOSE_LOGO_CLIENT_MISSING no logo, campo clientId, como aviso', () => {
    const input = inputOf(withoutClientId, { client: null });

    expect(headerLogoIssues(input)).toEqual([
      {
        code: 'SPOT_COMPOSE_LOGO_CLIENT_MISSING',
        part: 2,
        blockId: COMPOSE_IDS.header,
        elementId: COMPOSE_IDS.logo,
        field: 'clientId',
        message: 'Escolha o cliente do logo.',
        blocksCreate: false,
      },
    ]);
    expect(composeIssuesOf(input).canCreate).toBe(true);
  });

  it('cliente sem logo cadastrado: SPOT_COMPOSE_CLIENT_NO_LOGO, com a mensagem da spec', () => {
    expect(headerLogoIssues(inputOf(nothing, noLogo))).toEqual([
      {
        code: 'SPOT_COMPOSE_CLIENT_NO_LOGO',
        part: 2,
        blockId: COMPOSE_IDS.header,
        elementId: COMPOSE_IDS.logo,
        field: 'clientId',
        message: 'O cliente não tem logo cadastrado. Escolha outro cliente ou esconda o logo.',
        blocksCreate: false,
      },
    ]);
  });

  it('cliente com logo não dá pendência', () => {
    expect(headerLogoIssues(inputOf(nothing))).toEqual([]);
  });

  it.each<[string, Mutation]>([
    ['logo escondido', (d) => ((d.clientId = null), (header(d).elements[0].visible = false))],
    ['topo escondido', (d) => ((d.clientId = null), (header(d).visible = false))],
    [
      'topo sem logo',
      (d) => ((d.clientId = null), (header(d).elements = header(d).elements.slice(1))),
    ],
  ])('sem cliente e com %s: nenhuma pendência do logo', (_name, mutate) => {
    expect(headerLogoIssues(inputOf(mutate, { client: null }))).toEqual([]);
  });

  it.each<[string, Mutation]>([
    ['logo escondido', (d) => (header(d).elements[0].visible = false)],
    ['topo escondido', (d) => (header(d).visible = false)],
  ])('cliente sem logo e com %s: nenhuma pendência do logo', (_name, mutate) => {
    expect(headerLogoIssues(inputOf(mutate, noLogo))).toEqual([]);
  });

  it('cliente apagado (clientId guardado, client null, item em missingRefs): só SPOT_COMPOSE_CLIENT_GONE, nunca "sem logo" nem "sem cliente"', () => {
    const missingRefs = [
      {
        kind: 'client' as const,
        id: COMPOSE_IDS.client,
        blockId: COMPOSE_IDS.header,
        elementId: COMPOSE_IDS.logo,
        notFound: { code: 'X', message: 'x' },
      },
    ];
    const input = inputOf(nothing, { client: null, missingRefs });

    expect(headerLogoIssues(input)).toEqual([]);
    expect(composeIssuesOf(input).issues.map((issue) => issue.code)).toEqual([
      'SPOT_COMPOSE_CLIENT_GONE',
    ]);
  });
});

describe('emptyTextIssues (D-7)', () => {
  const messageOf = (mutate: Mutation) =>
    emptyTextIssues(inputOf(mutate)).map((issue) => [issue.part, issue.elementId, issue.message]);

  it('slogan vazio: parte 2, o elemento, field "text" e a mensagem do slogan', () => {
    expect(
      emptyTextIssues(inputOf((d) => Object.assign(header(d).elements[1], { text: '' }))),
    ).toEqual([
      {
        code: 'SPOT_COMPOSE_TEXT_EMPTY',
        part: 2,
        blockId: COMPOSE_IDS.header,
        elementId: COMPOSE_IDS.slogan,
        field: 'text',
        message: 'O slogan está vazio. Escreva o slogan ou esconda o slogan.',
        blocksCreate: false,
      },
    ]);
  });

  it('só espaços na validade: a pendência da parte 4', () => {
    expect(messageOf((d) => Object.assign(footer(d).elements[2], { text: '   ' }))).toEqual([
      [4, COMPOSE_IDS.validity, 'A validade está vazia. Escreva a validade ou esconda a validade.'],
    ]);
  });

  it('endereço e telefone vazios e visíveis, nessa ordem', () => {
    expect(
      messageOf((d) => {
        Object.assign(footer(d).elements[0], { text: '' });
        Object.assign(footer(d).elements[1], { text: '' });
        footer(d).elements[1].visible = true;
      }),
    ).toEqual([
      [4, COMPOSE_IDS.address, 'O endereço está vazio. Escreva o endereço ou esconda o endereço.'],
      [4, COMPOSE_IDS.phone, 'O telefone está vazio. Escreva o telefone ou esconda o telefone.'],
    ]);
  });

  it('texto livre vazio: a mensagem do topo e a do rodapé', () => {
    const free = (id: string) =>
      composeTextElement({
        id,
        kind: 'text',
        rect: { x: 0.1, y: 0.1, w: 0.5, h: 0.03 },
        text: '',
        color: '#FFFFFF',
        align: 'center',
      });
    expect(
      messageOf((d) => {
        header(d).elements.push(free('00000000-0000-4000-8000-0000000000a1'));
        footer(d).elements.push(free('00000000-0000-4000-8000-0000000000a2'));
      }),
    ).toEqual([
      [
        2,
        '00000000-0000-4000-8000-0000000000a1',
        'O texto livre do cabeçalho está vazio. Escreva o texto ou remova o texto livre.',
      ],
      [
        4,
        '00000000-0000-4000-8000-0000000000a2',
        'O texto livre do rodapé está vazio. Escreva o texto ou remova o texto livre.',
      ],
    ]);
  });

  it.each<[string, Mutation]>([
    ['telefone vazio e escondido', (d) => Object.assign(footer(d).elements[1], { text: '' })],
    [
      'rodapé escondido, com o endereço vazio',
      (d) => ((footer(d).visible = false), Object.assign(footer(d).elements[0], { text: '' })),
    ],
    [
      'topo escondido, com o slogan vazio',
      (d) => ((header(d).visible = false), Object.assign(header(d).elements[1], { text: '' })),
    ],
    [
      'slogan escondido e vazio',
      (d) => (
        (header(d).elements[1].visible = false),
        Object.assign(header(d).elements[1], { text: '' })
      ),
    ],
  ])('%s: nenhuma pendência', (_name, mutate) => {
    expect(messageOf(mutate)).toEqual([]);
  });

  it('a ordem é a da parte e, dentro dela, a dos elementos: topo (slogan) antes do rodapé (endereço, validade)', () => {
    expect(
      emptyTextIssues(
        inputOf((d) => {
          Object.assign(header(d).elements[1], { text: '' });
          Object.assign(footer(d).elements[2], { text: '' });
          Object.assign(footer(d).elements[0], { text: '' });
        }),
      ).map((issue) => issue.elementId),
    ).toEqual([COMPOSE_IDS.slogan, COMPOSE_IDS.address, COMPOSE_IDS.validity]);
  });
});

describe('ordem em SPOT_COMPOSE_ISSUE_RULES (design.md, "Regras de cálculo")', () => {
  const position = (rule: Parameters<typeof SPOT_COMPOSE_ISSUE_RULES.indexOf>[0]) =>
    SPOT_COMPOSE_ISSUE_RULES.indexOf(rule);

  it('headerLogoIssues antes de emptyTextIssues, as duas depois de clientGoneIssue e antes de characterGoneIssue', () => {
    expect(position(clientGoneIssue)).toBeGreaterThanOrEqual(0);
    expect(position(clientGoneIssue)).toBeLessThan(position(headerLogoIssues));
    expect(position(headerLogoIssues)).toBeLessThan(position(emptyTextIssues));
    expect(position(emptyTextIssues)).toBeLessThan(position(characterGoneIssue));
  });

  const emptySloganAndAddress: Mutation = (d) => {
    Object.assign(header(d).elements[1], { text: '' });
    Object.assign(footer(d).elements[0], { text: '' });
  };
  const pairsOf = (input: SpotComposeIssueInput) =>
    composeIssuesOf(input).issues.map((issue) => [issue.code, issue.elementId]);

  it('sem cliente, com o slogan e o endereço vazios: o logo, o slogan e o endereço, nessa ordem', () => {
    const input = inputOf((d) => (withoutClientId(d), emptySloganAndAddress(d)), { client: null });

    expect(pairsOf(input)).toEqual([
      ['SPOT_COMPOSE_LOGO_CLIENT_MISSING', COMPOSE_IDS.logo],
      ['SPOT_COMPOSE_TEXT_EMPTY', COMPOSE_IDS.slogan],
      ['SPOT_COMPOSE_TEXT_EMPTY', COMPOSE_IDS.address],
    ]);
  });

  it('cliente e personagem apagados, com o slogan vazio: cliente, texto vazio e personagem, nessa ordem', () => {
    const gone = (kind: 'client' | 'kit', elementId: string) => ({
      kind,
      id: COMPOSE_IDS.client,
      blockId: null,
      elementId,
      notFound: { code: 'X', message: 'x' },
    });
    const input = inputOf((d) => Object.assign(header(d).elements[1], { text: '' }), {
      client: null,
      missingRefs: [gone('kit', COMPOSE_IDS.logo), gone('client', COMPOSE_IDS.logo)],
    });

    expect(pairsOf(input)).toEqual([
      ['SPOT_COMPOSE_CLIENT_GONE', COMPOSE_IDS.logo],
      ['SPOT_COMPOSE_TEXT_EMPTY', COMPOSE_IDS.slogan],
      ['SPOT_COMPOSE_CHARACTER_GONE', COMPOSE_IDS.logo],
    ]);
  });

  it('um descritor com o logo sem cliente, o texto vazio, o cliente e o personagem apagados: as quatro, na ordem da lista', () => {
    const input = inputOf((d) => (withoutClientId(d), emptySloganAndAddress(d)), {
      client: null,
      missingRefs: [
        {
          kind: 'kit',
          id: COMPOSE_IDS.client,
          blockId: null,
          elementId: COMPOSE_IDS.slogan,
          notFound: { code: 'X', message: 'x' },
        },
        {
          kind: 'client',
          id: COMPOSE_IDS.client,
          blockId: null,
          elementId: COMPOSE_IDS.logo,
          notFound: { code: 'X', message: 'x' },
        },
      ],
    });

    expect(composeIssuesOf(input).issues.map((issue) => issue.code)).toEqual([
      'SPOT_COMPOSE_CLIENT_GONE',
      'SPOT_COMPOSE_LOGO_CLIENT_MISSING',
      'SPOT_COMPOSE_TEXT_EMPTY',
      'SPOT_COMPOSE_TEXT_EMPTY',
      'SPOT_COMPOSE_CHARACTER_GONE',
    ]);
  });
});
