import { composedEngineRatio } from './spot-composed-engine-ratio';

const HEDRA_RATIOS = ['1:1', '4:3', '3:4', '16:9', '9:16', '9:21', '21:9'];

describe('composedEngineRatio: a razão da imagem que o motor recebe no modo "Compor a peça" (61, D-17; 62, 1.21)', () => {
  it('a razão aceita mais próxima do retângulo do personagem, com o rótulo que vai ao motor', () => {
    expect(composedEngineRatio({ targetAspect: 0.6 }, HEDRA_RATIOS)).toEqual({
      label: '9:16',
      ratio: 9 / 16,
    });
    expect(composedEngineRatio({ targetAspect: 1.1 }, HEDRA_RATIOS)).toEqual({
      label: '1:1',
      ratio: 1,
    });
  });

  it.each<[string, string[] | null]>([
    ['null', null],
    ['lista vazia', []],
  ])(
    'motor sem razões aceitas (%s): sem rótulo, a razão é a do próprio retângulo',
    (_name, ratios) => {
      expect(composedEngineRatio({ targetAspect: 0.6 }, ratios)).toEqual({
        label: null,
        ratio: 0.6,
      });
    },
  );
});
