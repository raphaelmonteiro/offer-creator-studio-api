import type {
  SpotComposeBackgroundBlock,
  SpotComposeBlock,
  SpotComposeBlockType,
  SpotComposeCard,
  SpotComposeCharacterBlock,
  SpotComposeDescriptor,
  SpotComposeElement,
  SpotComposeFooterBlock,
  SpotComposeHeaderBlock,
  SpotComposeOffersBlock,
} from './spot-compose-descriptor';

/** Uuid determinístico (`n` de 1 a 9999) para os ids do descritor de teste. */
export function composeId(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

export const COMPOSE_IDS = {
  client: composeId(1),
  kit: composeId(2),
  background: composeId(10),
  header: composeId(11),
  offers: composeId(12),
  footer: composeId(13),
  character: composeId(14),
  logo: composeId(20),
  slogan: composeId(21),
  address: composeId(22),
  phone: composeId(23),
  validity: composeId(24),
  /** Do primeiro ao sexto card (`composeId(30 + i)`). */
  card: (position: number): string => composeId(30 + position),
  image: (position: number): string => composeId(40 + position),
} as const;

const RECT = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });

function card(
  position: number,
  fields: Pick<SpotComposeCard, 'name' | 'price' | 'originalPrice' | 'unit' | 'badge'> & {
    spokenOrder: number | null;
    rect: SpotComposeCard['rect'];
  },
): SpotComposeCard {
  return {
    id: COMPOSE_IDS.card(position),
    galleryImageId: COMPOSE_IDS.image(position),
    ...fields,
  };
}

export function composeTextElement(fields: {
  id: string;
  kind: Exclude<SpotComposeElement['kind'], 'logo'>;
  rect: SpotComposeCard['rect'];
  text: string;
  color: string;
  align: 'left' | 'center' | 'right';
  visible?: boolean;
}): SpotComposeElement {
  return { ...fields, visible: fields.visible ?? true, size: 'M' };
}

type CardRow = [
  string,
  string,
  string | null,
  string | null,
  string | null,
  number | null,
  number,
  number,
];

/** nome, preço, preço "de", unidade, selo, ordem da fala, x e y do card (todos com w 0,42 e h 0,18). */
const CARD_ROWS: CardRow[] = [
  ['Papel Higiênico 12 rolos', '18,90', '22,90', 'pct', null, 1, 0.06, 0.15],
  ['Macarrão Espaguete 500g', '4,99', null, null, 'Oferta', 2, 0.52, 0.15],
  ['Frango Assado', '29,90', null, 'un', null, 3, 0.52, 0.3],
  ['Leite Integral 1L', '5,49', null, null, null, 4, 0.06, 0.3],
  ['Arroz Tipo 1 5kg', '24,90', null, 'pct', null, 5, 0.06, 0.45],
  ['Café Torrado 500g', '14,90', null, null, null, null, 0.52, 0.45],
];

function fixtureCards(): SpotComposeCard[] {
  return CARD_ROWS.map(([name, price, originalPrice, unit, badge, spokenOrder, x, y], index) =>
    card(index + 1, {
      name,
      price,
      originalPrice,
      unit,
      badge,
      spokenOrder,
      rect: RECT(x, y, 0.42, 0.18),
    }),
  );
}

function offersBlock(): SpotComposeOffersBlock {
  return {
    id: COMPOSE_IDS.offers,
    type: 'offers',
    rect: RECT(0.04, 0.14, 0.92, 0.62),
    z: 2,
    visible: true,
    panel: { enabled: false, color: '#FFFFFF', corners: 'rounded' },
    style: {
      model: 'red_seal',
      cardBg: '#FFFFFF',
      sealBg: '#D7261E',
      priceColor: '#FFE600',
      showOriginalPrice: true,
      showUnit: true,
      showBadge: true,
    },
    cards: fixtureCards(),
  };
}

function headerBlock(): SpotComposeHeaderBlock {
  return {
    id: COMPOSE_IDS.header,
    type: 'header',
    rect: RECT(0, 0, 1, 0.12),
    z: 1,
    visible: true,
    band: { kind: 'none' },
    sloganInOpening: true,
    elements: [
      { id: COMPOSE_IDS.logo, kind: 'logo', rect: RECT(0.05, 0.03, 0.35, 0.07), visible: true },
      composeTextElement({
        id: COMPOSE_IDS.slogan,
        kind: 'slogan',
        rect: RECT(0.45, 0.04, 0.5, 0.05),
        text: 'Ofertas que cabem no bolso',
        color: '#FFFFFF',
        align: 'right',
      }),
    ],
  };
}

function footerBlock(): SpotComposeFooterBlock {
  const dark = { color: '#171717', align: 'left' } as const;
  return {
    id: COMPOSE_IDS.footer,
    type: 'footer',
    rect: RECT(0, 0.8, 1, 0.2),
    z: 3,
    visible: true,
    band: { kind: 'solid', color: '#FFD60A', corners: 'square' },
    addressValidityInClosing: true,
    elements: [
      composeTextElement({
        ...dark,
        id: COMPOSE_IDS.address,
        kind: 'address',
        rect: RECT(0.26, 0.84, 0.6, 0.03),
        text: 'Rua das Flores, 120 · Centro',
      }),
      composeTextElement({
        ...dark,
        id: COMPOSE_IDS.phone,
        kind: 'phone',
        rect: RECT(0.26, 0.88, 0.4, 0.03),
        text: '(DD) 0000-0000',
        visible: false,
      }),
      composeTextElement({
        ...dark,
        id: COMPOSE_IDS.validity,
        kind: 'validity',
        rect: RECT(0.26, 0.91, 0.61, 0.03),
        text: 'Ofertas válidas de 02/12 a 06/12',
      }),
    ],
  };
}

function backgroundBlock(): SpotComposeBackgroundBlock {
  return {
    id: COMPOSE_IDS.background,
    type: 'background',
    rect: RECT(0, 0, 1, 1),
    z: 0,
    visible: true,
    fill: { kind: 'solid', color: '#0E7A3B' },
    ai: { prompt: 'Raios de sol verdes, clima de feirão, sem nada escrito', generatedIds: [] },
  };
}

function characterBlock(): SpotComposeCharacterBlock {
  return {
    id: COMPOSE_IDS.character,
    type: 'character',
    rect: RECT(0.05, 0.82, 0.17, 0.18),
    z: 4,
    visible: true,
    kitId: COMPOSE_IDS.kit,
    bibleVersion: 3,
    framing: 'full',
    cut: { ratio: null, touches: null },
  };
}

/**
 * A "Grade com personagem no rodapé" do spec (9:16, Mercado Bom Preço, fundo verde, topo com logo e slogan, seis cards com
 * cinco falados, rodapé amarelo com o telefone escondido e o Fazendeiro inteiro no rodapé): válida, completa e sem
 * pendência. Cada chamada devolve um objeto novo, que o teste pode mudar.
 */
export function composeDescriptorFixture(): SpotComposeDescriptor {
  return {
    schemaVersion: 1,
    format: '9:16',
    clientId: COMPOSE_IDS.client,
    arrangement: 'grid_footer',
    speech: {
      opening: {
        text: 'Olá! Aqui é o Fazendeiro, do Mercado Bom Preço. Olha só as ofertas da semana!',
        source: 'operator',
      },
      closing: {
        text: 'Corre pro Bom Preço! Ofertas válidas até domingo, na Rua das Flores, 120.',
        source: 'operator',
      },
    },
    blocks: [backgroundBlock(), headerBlock(), offersBlock(), footerBlock(), characterBlock()],
  };
}

/** O bloco do tipo pedido (lança se o descritor de teste não o tem), já com o tipo certo. */
export function composeBlock<T extends SpotComposeBlockType>(
  descriptor: SpotComposeDescriptor,
  type: T,
): Extract<SpotComposeBlock, { type: T }> {
  const block = descriptor.blocks.find((candidate) => candidate.type === type);
  if (!block) throw new Error(`o descritor de teste não tem o bloco ${type}`);
  return block as Extract<SpotComposeBlock, { type: T }>;
}
