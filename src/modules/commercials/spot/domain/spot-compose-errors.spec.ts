import { HttpException } from '@nestjs/common';
import { composeArtInvalid, SpotComposeArtInvalidError } from './spot-compose-art-invalid';
import { composeErrorToHttp, composeInvalid, SpotComposeInvalidError } from './spot-compose-errors';
import { SpotRuleError } from './spot-errors';

describe('composeErrorToHttp', () => {
  it('recusa de estrutura vira 400 SPOT_COMPOSE_DOCUMENT_INVALID com o caminho', () => {
    const err = new SpotComposeInvalidError(
      'blocks[1].type',
      'O descritor tem dois blocos de fundo.',
    );
    const http = composeErrorToHttp(err) as HttpException;
    expect(http).toBeInstanceOf(HttpException);
    expect(http.getStatus()).toBe(400);
    expect(http.getResponse()).toEqual({
      code: 'SPOT_COMPOSE_DOCUMENT_INVALID',
      message: 'O descritor tem dois blocos de fundo.',
      details: { path: 'blocks[1].type' },
    });
  });

  it('recusa de regra segue o 422 de sempre, e outro erro volta como veio', () => {
    const rule = composeErrorToHttp(
      new SpotRuleError('SPOT_TEXT_HAS_PRICE', 'x', { field: 'opening' }),
    ) as HttpException;
    expect(rule.getStatus()).toBe(422);
    expect(rule.getResponse()).toMatchObject({
      code: 'SPOT_TEXT_HAS_PRICE',
      details: { field: 'opening' },
    });
    const other = new Error('boom');
    expect(composeErrorToHttp(other)).toBe(other);
  });

  it('composeInvalid lança a recusa de estrutura', () => {
    expect(() => composeInvalid('blocks', 'sem fundo')).toThrow(SpotComposeInvalidError);
  });

  it('arte que não é PNG do formato vira 400 SPOT_COMPOSE_ART_INVALID, sem details', () => {
    const http = composeErrorToHttp(
      new SpotComposeArtInvalidError('A arte precisa ser uma imagem PNG.'),
    ) as HttpException;
    expect(http.getStatus()).toBe(400);
    expect(http.getResponse()).toEqual({
      code: 'SPOT_COMPOSE_ART_INVALID',
      message: 'A arte precisa ser uma imagem PNG.',
    });
    expect(() => composeArtInvalid('x')).toThrow(SpotComposeArtInvalidError);
  });
});
