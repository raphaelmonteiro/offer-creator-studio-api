import { parseOperationParams } from './spot-operation-params';

const OFFER = '44444444-4444-4444-8444-444444444444';
const UPLOAD = '55555555-5555-4555-8555-555555555555';

describe('parseOperationParams: composedArtUploadId do update_offer (D-19)', () => {
  it('uuid válido entra nos params', () => {
    expect(
      parseOperationParams('update_offer', {
        offerBeatId: OFFER,
        price: '19,90',
        composedArtUploadId: UPLOAD,
      }),
    ).toEqual({
      operation: 'update_offer',
      offerBeatId: OFFER,
      price: '19,90',
      composedArtUploadId: UPLOAD,
    });
  });

  it.each([undefined, null])(
    '%p vale como ausente (L-24): o campo não entra nos params',
    (value) => {
      const params = parseOperationParams('update_offer', {
        offerBeatId: OFFER,
        composedArtUploadId: value,
      });

      expect(params).toEqual({ operation: 'update_offer', offerBeatId: OFFER });
      expect(params).not.toHaveProperty('composedArtUploadId');
    },
  );

  it.each(['', 'abc', 123, {}])('%p não é uuid: 400 VALIDATION_ERROR', (value) => {
    expect(() =>
      parseOperationParams('update_offer', { offerBeatId: OFFER, composedArtUploadId: value }),
    ).toThrow(
      expect.objectContaining({
        status: 400,
        response: expect.objectContaining({ message: 'composedArtUploadId: id inválido.' }),
      }),
    );
  });
});
