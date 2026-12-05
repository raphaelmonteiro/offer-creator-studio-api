import {
  MC_CUTOUT_MATTE_COVERAGE_MAX,
  MC_CUTOUT_MATTE_COVERAGE_MIN,
} from '../../domain/mc-cutout-quality';
import { composedEnginePlacement } from './spot-composed-engine-placement';
import { composedOpenEdges } from './spot-clip-composed';
import { conformedMockFrames } from './spot-clip-mock-frames.testutil';
import { mockClipGeometry } from './spot-clip-mock-geometry';
import type { MockClipComposed } from './spot-clip-mock-geometry';
import { judgeFraming, motionBox } from './spot-framing';
import type { FrameEdge } from './spot-framing';
import type { SpotComposeFraming } from './spot-compose-descriptor';

/** As razões do motor Hedra (`spot-engines.ts`) e três retângulos sem razão aceita (motor sem o campo). */
const HEDRA_RATIOS = ['1:1', '4:3', '3:4', '16:9', '9:16', '9:21', '21:9'];
const RATIOS: Array<[string, number]> = [
  ...HEDRA_RATIOS.map((label): [string, number] => {
    const [w, h] = label.split(':').map(Number);
    return [label, w / h];
  }),
  ['retângulo estreito 0,3', 0.3],
  ['retângulo 0,95', 0.95],
  ['retângulo largo 3,2', 3.2],
];
const FRAMINGS: SpotComposeFraming[] = ['full', 'half_body', 'bust'];
const KEY = '#00B140' as const;

/** A imagem que o motor recebeu: a figura 300 × 600 na razão (a conta de `composedEngineImage`). */
const tileOf = (ratio: number) =>
  composedEnginePlacement({ width: 300, height: 600 }, ratio).canvas;

/** O que o ingest diz do clipe falso na razão `ratio`: região no meio da arte (nenhuma borda dela é a do quadro). */
function judged(args: { ratio: number; cropped: boolean; framing: SpotComposeFraming }) {
  const composed: MockClipComposed = { keyColor: KEY, ratio: args.ratio };
  const geometry = mockClipGeometry({ cropped: args.cropped, composed });
  const { frames, crop } = conformedMockFrames(geometry, tileOf(args.ratio));
  const result = judgeFraming({
    bbox: motionBox(frames),
    edgesOnFrame: { left: false, right: false, top: false, bottom: false },
    score: 1,
    lowScore: false,
    openEdges: composedOpenEdges({ framing: args.framing }),
  });
  return { geometry, crop, result };
}

describe('mockClipGeometry: o clipe falso dos modos atuais não muda (62, 1.21)', () => {
  it('ok: 320 x 280 cinza, retângulo 90 x 150 que varre de 75 a 245 px com o topo em 65', () => {
    expect(mockClipGeometry({ cropped: false })).toEqual({
      width: 320,
      height: 280,
      background: '0x808080',
      rect: { width: 90, height: 150 },
      left: 115,
      amplitude: 40,
      top: 65,
    });
  });

  it('cropped: o mesmo clipe com o retângulo no topo', () => {
    expect(mockClipGeometry({ cropped: true })).toMatchObject({ width: 320, height: 280, top: 0 });
  });
});

describe('mockClipGeometry no modo "Compor a peça": a causa do CROPPED_EDGE (62, 1.21)', () => {
  it('o clipe de sempre, cortado para a razão 9:16 da imagem do motor, tem a varredura de ponta a ponta (x 0, w 1)', () => {
    const { frames, crop } = conformedMockFrames(
      mockClipGeometry({ cropped: false }),
      tileOf(9 / 16),
    );

    expect(crop).toMatchObject({ width: 156, height: 280, x: 82 }); // a varredura vai de 75 a 245 e o corte fica com 82 a 238
    expect(motionBox(frames)).toMatchObject({ x: 0, w: 1 });
  });

  it('com o clipe de sempre a tomada reprova nas duas bordas laterais, que não são as do quadro', () => {
    const { frames } = conformedMockFrames(mockClipGeometry({ cropped: false }), tileOf(9 / 16));
    const result = judgeFraming({
      bbox: motionBox(frames),
      edgesOnFrame: { left: false, right: false, top: false, bottom: false },
      score: 1,
      lowScore: false,
      openEdges: composedOpenEdges({ framing: 'full' }),
    });

    expect(result).toMatchObject({ ok: false, reason: 'CROPPED_EDGE', edges: ['left', 'right'] });
  });
});

describe.each(RATIOS)('mockClipGeometry composto na razão %s (62, 1.21)', (_name, ratio) => {
  it.each(FRAMINGS)(
    '%s: sem corte no conform e o enquadramento passa sem borda livre além da do corte',
    (framing) => {
      const { crop, result } = judged({ ratio, cropped: false, framing });

      expect(crop).toBeNull();
      expect(result).toMatchObject({ ok: true });
      expect(result.reason).toBeUndefined();
    },
  );

  it('cropped: o retângulo encosta no topo e a tomada reprova por CROPPED_EDGE, em qualquer enquadramento', () => {
    for (const framing of FRAMINGS) {
      const { result } = judged({ ratio, cropped: true, framing });
      expect(result).toMatchObject({ ok: false, reason: 'CROPPED_EDGE' });
      expect(result.edges as FrameEdge[]).toEqual(['top']);
    }
  });

  it('o fundo é a cor-chave e o retângulo cobre uma fração do quadro que o recorte aceita', () => {
    const geometry = mockClipGeometry({ cropped: false, composed: { keyColor: KEY, ratio } });
    const share = (geometry.rect.width * geometry.rect.height) / (geometry.width * geometry.height);

    expect(geometry.background).toBe('0x00B140');
    expect(geometry.width % 2).toBe(0);
    expect(geometry.height % 2).toBe(0);
    expect(share).toBeGreaterThan(MC_CUTOUT_MATTE_COVERAGE_MIN);
    expect(share).toBeLessThan(MC_CUTOUT_MATTE_COVERAGE_MAX);
  });
});

describe('mockClipGeometry composto: cor-chave azul e a razão do quadro', () => {
  it('a chave azul vira o fundo do clipe', () => {
    const geometry = mockClipGeometry({
      cropped: false,
      composed: { keyColor: '#0047BB', ratio: 1 },
    });
    expect(geometry.background).toBe('0x0047BB');
  });

  it('o lado maior tem 320 px e o outro sai da razão, par', () => {
    const wide = mockClipGeometry({ cropped: false, composed: { keyColor: KEY, ratio: 16 / 9 } });
    const tall = mockClipGeometry({ cropped: false, composed: { keyColor: KEY, ratio: 9 / 16 } });

    expect([wide.width, wide.height]).toEqual([320, 180]);
    expect([tall.width, tall.height]).toEqual([180, 320]);
  });
});
