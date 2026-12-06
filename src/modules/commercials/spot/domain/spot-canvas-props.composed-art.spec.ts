import { fractionToPx } from '../../spot-canvas/spot-canvas.geometry';
import { spotCanvasPropsIssues } from '../../spot-canvas/spot-canvas.props';
import { composeBlock, composeDescriptorFixture } from './spot-compose-descriptor.testutil';
import { composedSpotDocument } from './spot-composed-document.testutil';
import { buildSpotCanvasProps } from './spot-canvas-props';
import type { SpotDocument } from './spot-document';
import { HEDRA_ASPECT_RATIOS } from './spot-hedra-aspect-ratios.testutil';

const SIZE = { width: 1080, height: 1920 };
const urls = {
  art: 'http://x/back.png',
  clip: 'http://x/clip.webm',
  audio: 'http://x/a.mp3',
  foreground: 'http://x/front.png',
  highlight: 'http://x/flat.png',
};

/** O documento do spot composto com os z do bloco de ofertas e do personagem que o teste pede. */
function documentWith(z: { offers: number; character: number }): SpotDocument {
  const descriptor = composeDescriptorFixture();
  composeBlock(descriptor, 'offers').z = z.offers;
  composeBlock(descriptor, 'character').z = z.character;
  return composedSpotDocument(descriptor);
}

/** Um destaque por card falado (o "só na tela" não tem destaque), na janela de 1 s a 2 s. */
function compiledFor(document: SpotDocument) {
  const photos = document.coverage.regions.filter(
    (r) => r.kind === 'photo' && r.offerBeatId !== null,
  );
  return {
    totalMs: 4000,
    highlights: photos.map((r) => ({ coverageRegionIds: [r.id], fromMs: 1000, toMs: 2000 })),
  };
}

const propsOf = (document: SpotDocument, over: Partial<typeof urls> | null = null) =>
  buildSpotCanvasProps({
    document,
    compiled: compiledFor(document),
    urls: over === null ? urls : { ...urls, ...over },
  });

describe('buildSpotCanvasProps do spot composto: os planos e o personagem com alfa (D-20, C-5)', () => {
  const document = documentWith({ offers: 2, character: 4 });

  it('a arte é o plano de trás, o plano da frente vem logo depois e o destaque lê a arte achatada', () => {
    const props = propsOf(document);

    expect(props.artSrc).toBe('http://x/back.png');
    expect(props.foreground).toEqual({ src: 'http://x/front.png' });
    expect(props.highlightSrc).toBe('http://x/flat.png');
  });

  it('sem plano da frente: foreground é null (e não ausente), e a arte achatada segue em highlightSrc', () => {
    const props = propsOf(document, { foreground: null });

    expect(props.foreground).toBeNull();
    expect(props.highlightSrc).toBe('http://x/flat.png');
  });

  it('o clipe é o personagem com alfa, na caixa da imagem do motor levada à peça em px do quadro (que pode passar da borda)', () => {
    const descriptor = composeDescriptorFixture();
    const character = composeBlock(descriptor, 'character');
    character.rect = { x: 0.05, y: 0.82, w: 0.4, h: 0.3 };
    const props = propsOf(composedSpotDocument(descriptor));

    // Sem a lista de razões do motor (`null`): a razão é 1,5 vez a proporção do retângulo (0,75) e a figura fica a 90 % da
    // altura, então a caixa tem 576 / 0,9 = 640 px de altura e 720 de largura, com o centro e a base do retângulo.
    expect(props.clip).toMatchObject({ src: 'http://x/clip.webm', alpha: true });
    expect(props.clip?.box).toEqual({ x: -90, y: 1510, w: 720, h: 640 });
    expect(spotCanvasPropsIssues(props)).toEqual([]);
  });

  it('com a lista da Hedra, a caixa leva a razão da imagem do motor (a proporção 0,75 do retângulo vai em 4:3, a razão pedida é 1,125): a engineAspectRatios muda o clip.box', () => {
    const descriptor = composeDescriptorFixture();
    composeBlock(descriptor, 'character').rect = { x: 0.05, y: 0.82, w: 0.4, h: 0.3 };
    const document = composedSpotDocument(descriptor);
    const props = buildSpotCanvasProps({
      document,
      compiled: compiledFor(document),
      urls,
      engineAspectRatios: HEDRA_ASPECT_RATIOS,
    });

    expect(props.clip?.box).toEqual({ x: -157, y: 1510, w: 853, h: 640 });
  });

  it('a região do clipe é a parte visível do personagem (a mesma do documento), dentro do quadro', () => {
    const props = propsOf(document);

    expect(props.clip?.region).toEqual(fractionToPx(document.region, SIZE));
  });
});

describe('buildSpotCanvasProps do spot composto: camada do destaque (D-24, C-14)', () => {
  const layersOf = (document: SpotDocument) => propsOf(document).highlights.map((h) => h.layer);

  it('bloco de ofertas com z abaixo do personagem: todo card falado sobe atrás dele (under_clip)', () => {
    const layers = layersOf(documentWith({ offers: 2, character: 4 }));

    expect(layers.length).toBeGreaterThan(0);
    expect(layers.every((layer) => layer === 'under_clip')).toBe(true);
  });

  it('bloco de ofertas com z acima do personagem: o card sobe por cima dele (over_clip)', () => {
    const layers = layersOf(documentWith({ offers: 5, character: 4 }));

    expect(layers.length).toBeGreaterThan(0);
    expect(layers.every((layer) => layer === 'over_clip')).toBe(true);
  });

  it('z igual não é "abaixo": o card fica por cima (over_clip)', () => {
    expect(
      layersOf(documentWith({ offers: 4, character: 4 })).every((l) => l === 'over_clip'),
    ).toBe(true);
  });

  it('as props com o layer são válidas para o render', () => {
    expect(spotCanvasPropsIssues(propsOf(documentWith({ offers: 2, character: 4 })))).toEqual([]);
  });
});

describe('buildSpotCanvasProps dos modos atuais: nenhum campo novo (D-20, D-24)', () => {
  it.each(['upload', 'chroma', 'generated'] as const)(
    'arte %s: sem highlightSrc, foreground, alpha, box nem layer, mesmo com as URLs novas nas entradas',
    (kind) => {
      const document = documentWith({ offers: 2, character: 4 });
      document.art.kind = kind;
      const props = propsOf(document);

      expect(props).not.toHaveProperty('highlightSrc');
      expect(props).not.toHaveProperty('foreground');
      expect(props.clip).not.toHaveProperty('alpha');
      expect(props.clip).not.toHaveProperty('box');
      expect(props.highlights.length).toBeGreaterThan(0);
      for (const h of props.highlights) expect(h).not.toHaveProperty('layer');
    },
  );
});
