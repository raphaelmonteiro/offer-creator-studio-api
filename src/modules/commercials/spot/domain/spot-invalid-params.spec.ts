import { invalidParams } from './spot-invalid-params';

describe('invalidParams (62, 1.12, R4)', () => {
  it('é um 400 com code VALIDATION_ERROR e a mensagem do campo', () => {
    const error = invalidParams('offerBeatId: não é o card da arte enviada.');

    expect(error.getStatus()).toBe(400);
    expect(error.getResponse()).toEqual({
      code: 'VALIDATION_ERROR',
      message: 'offerBeatId: não é o card da arte enviada.',
    });
  });
});
