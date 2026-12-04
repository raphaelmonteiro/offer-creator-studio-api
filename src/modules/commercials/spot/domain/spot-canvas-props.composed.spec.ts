import { fractionToPx, SPOT_HIGHLIGHT_COLOR } from '../../spot-canvas/spot-canvas.geometry';
import { spotCanvasPropsIssues } from '../../spot-canvas/spot-canvas.props';
import { composeCoverageRegions } from './spot-compose-coverage';
import { composeBlock } from './spot-compose-descriptor.testutil';
import { composedSpeechLines } from './spot-compose-speech';
import { speechExampleDescriptor } from './spot-compose-speech.testutil';
import { buildSpotCanvasProps } from './spot-canvas-props';
import { SpotDocument } from './spot-document';
import { buildHighlights, TimelineBeat } from './spot-timeline';

const SIZE = { width: 1080, height: 1920 };
const urls = { art: 'http://x/a.png', clip: 'http://x/c.mp4', audio: 'http://x/a.mp3' };

/** Documento de exemplo da peça composta (as cinco falas do exemplo, "Café Torrado 500g" só na tela). */
function exampleDocument(kind: 'composed' | 'upload' | 'chroma' | 'generated') {
  const descriptor = speechExampleDescriptor();
  const offers = composedSpeechLines(descriptor).flatMap((line) =>
    line.kind === 'offer' ? [line] : [],
  );
  const beats = [
    { id: 'abertura', kind: 'opening' },
    ...offers.map((o) => ({
      id: o.cardId,
      kind: 'offer',
      snapshot: { name: o.name, price: o.price },
    })),
    { id: 'fechamento', kind: 'closing' },
  ];
  const document = {
    art: { kind, widthPx: SIZE.width, heightPx: SIZE.height },
    mode: 'full_frame',
    beats,
    coverage: { regions: composeCoverageRegions(descriptor) },
    finish: { vignette: false, backgroundPreset: 'none', channel: null },
  } as unknown as SpotDocument;
  // fala de cada oferta: 3,2 s, a primeira a partir de 2,8 s (a terceira fala de 9,2 s a 12,4 s)
  const timeline: TimelineBeat[] = beats.map((beat, i) => {
    const start = i === 0 ? 0 : i <= offers.length ? 2800 + 3200 * (i - 1) : 19000;
    return {
      beatId: beat.id,
      startMs: start,
      endMs: start + 3200,
      speechStartMs: start,
      speechEndMs: start + 3200,
      durationMs: 3200,
    };
  });
  const compiled = { totalMs: 22000, highlights: buildHighlights(document, timeline) };
  return { descriptor, props: buildSpotCanvasProps({ document, compiled, urls }) };
}

const cardNamed = (name: string) => {
  const found = composeBlock(speechExampleDescriptor(), 'offers').cards.find(
    (c) => c.name === name,
  );
  if (!found) throw new Error(`sem o card ${name}`);
  return found;
};

describe('destaque sem moldura na fala (D-19), arte composta', () => {
  const { props } = exampleDocument('composed');

  it('a terceira oferta falada ("Frango Assado", de 9,2 s a 12,4 s) ganha um lift na foto do card, de 276 a 372 quadros', () => {
    const frango = cardNamed('Frango Assado');
    const mine = props.highlights.filter((h) => h.id.startsWith(frango.id));
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({
      id: expect.stringMatching(new RegExp(`^${frango.id}:photo#`)),
      style: 'lift',
      fromFrame: 276,
      toFrame: 372,
      box: fractionToPx(frango.rect, SIZE),
    });
  });

  it('cada uma das cinco ofertas faladas tem um só destaque, na região :photo, e nenhum em :name ou :price', () => {
    const cards = [
      'Papel Higiênico 12 rolos',
      'Macarrão Espaguete 500g',
      'Frango Assado',
      'Cupim Bovino',
      'Arroz Tipo 1 5kg',
    ];
    for (const name of cards) {
      const ids = props.highlights
        .filter((h) => h.id.startsWith(cardNamed(name).id))
        .map((h) => h.id.split('#')[0]);
      expect(ids).toEqual([`${cardNamed(name).id}:photo`]);
    }
    expect(props.highlights.filter((h) => /:(name|price)#/.test(h.id))).toEqual([]);
  });

  it('o card só na tela ("Café Torrado 500g") não tem destaque', () => {
    const cafe = cardNamed('Café Torrado 500g');
    expect(props.highlights.filter((h) => h.id.startsWith(cafe.id))).toEqual([]);
  });

  it('o logo do fechamento também sobe sem moldura (todo destaque da peça composta é lift)', () => {
    const logos = props.highlights.filter((h) => !/:photo#/.test(h.id));
    expect(logos.map((h) => h.style)).toEqual(['lift']);
  });

  it('as props são válidas para o render', () => {
    expect(spotCanvasPropsIssues(props)).toEqual([]);
  });
});

describe('destaque dos outros spots sem mudança (D-24)', () => {
  it.each(['upload', 'chroma', 'generated'] as const)(
    'arte %s: as três regiões de cada oferta com a moldura de hoje, sem o campo style',
    (kind) => {
      const { props } = exampleDocument(kind);
      const frango = cardNamed('Frango Assado');
      const mine = props.highlights.filter((h) => h.id.startsWith(frango.id));
      expect(mine.map((h) => h.id.split('#')[0].split(':')[1])).toEqual(['photo', 'name', 'price']);
      for (const h of props.highlights) {
        expect(Object.keys(h)).not.toContain('style');
        expect(h).toMatchObject({ color: SPOT_HIGHLIGHT_COLOR, thickness: 10 });
      }
    },
  );
});
