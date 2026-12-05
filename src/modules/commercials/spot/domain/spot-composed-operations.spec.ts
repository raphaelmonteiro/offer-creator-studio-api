import { composedSpotDocument } from './spot-composed-document.testutil';
import { SpotRuleError } from './spot-errors';
import type { SpotDocument } from './spot-document';
import type { SpotOperationParams } from './spot-operation-params';
import {
  assertComposedOperationAllowed,
  assertComposedRegionsFixed,
} from './spot-composed-operations';

const UPLOAD = '55555555-5555-4555-8555-555555555555';
const OFFER = '44444444-4444-4444-8444-444444444444';
const REGION = { x: 0.1, y: 0.1, w: 0.3, h: 0.3 };

const withKind = (kind: SpotDocument['art']['kind']): SpotDocument => {
  const document = composedSpotDocument();
  document.art.kind = kind;
  return document;
};

function refusal(call: () => void): SpotRuleError {
  try {
    call();
  } catch (err) {
    expect(err).toBeInstanceOf(SpotRuleError);
    return err as SpotRuleError;
  }
  throw new Error('a operação deveria ser recusada');
}

describe('assertComposedRegionsFixed (coverage/detect e region/validate)', () => {
  it('spot composto: 422 SPOT_COMPOSED_OPERATION_UNAVAILABLE com "as regiões vêm da peça"', () => {
    const error = refusal(() => assertComposedRegionsFixed(withKind('composed')));

    expect(error.code).toBe('SPOT_COMPOSED_OPERATION_UNAVAILABLE');
    expect(error.message).toBe('Na peça composta, as regiões vêm da peça e não mudam aqui.');
  });

  it.each(['upload', 'chroma', 'generated'] as const)('arte %s: segue como hoje', (kind) => {
    expect(() => assertComposedRegionsFixed(withKind(kind))).not.toThrow();
  });
});

describe('assertComposedOperationAllowed (cotação)', () => {
  const composed = composedSpotDocument();

  it('set_region: 422 SPOT_COMPOSED_OPERATION_UNAVAILABLE com "o personagem fica onde você o pôs"', () => {
    const error = refusal(() =>
      assertComposedOperationAllowed(composed, { operation: 'set_region', region: REGION }),
    );

    expect(error.code).toBe('SPOT_COMPOSED_OPERATION_UNAVAILABLE');
    expect(error.message).toBe(
      'Na peça composta, o personagem fica onde você o pôs na peça e não muda aqui.',
    );
  });

  it('update_offer sem composedArtUploadId: 422 SPOT_COMPOSED_ART_REQUIRED com o texto do "O preço mudou"', () => {
    const error = refusal(() =>
      assertComposedOperationAllowed(composed, { operation: 'update_offer', offerBeatId: OFFER }),
    );

    expect(error.code).toBe('SPOT_COMPOSED_ART_REQUIRED');
    expect(error.message).toBe(
      'Na peça composta, o preço muda pelo "O preço mudou" desta tela, que refaz a arte.',
    );
  });

  it('update_offer com composedArtUploadId passa por aqui (a conferência do upload é da cotação do preço)', () => {
    expect(() =>
      assertComposedOperationAllowed(composed, {
        operation: 'update_offer',
        offerBeatId: OFFER,
        composedArtUploadId: UPLOAD,
      }),
    ).not.toThrow();
  });

  it.each<SpotOperationParams>([
    { operation: 'edit_script', opening: 'Olha as ofertas!' },
    { operation: 'set_preset', preset: 'comemora' },
    { operation: 'generate_another' },
    { operation: 'produce' },
  ])('$operation no spot composto: funciona como hoje', (params) => {
    expect(() => assertComposedOperationAllowed(composed, params)).not.toThrow();
  });

  it('nos outros modos set_region e update_offer sem upload seguem como hoje', () => {
    const upload = withKind('upload');

    expect(() =>
      assertComposedOperationAllowed(upload, { operation: 'set_region', region: REGION }),
    ).not.toThrow();
    expect(() =>
      assertComposedOperationAllowed(upload, { operation: 'update_offer', offerBeatId: OFFER }),
    ).not.toThrow();
  });
});
