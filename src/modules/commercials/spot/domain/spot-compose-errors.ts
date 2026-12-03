import { HttpException, HttpStatus } from '@nestjs/common';
import { spotErrorToHttp } from './spot-errors';

export const SPOT_COMPOSE_DOCUMENT_INVALID = 'SPOT_COMPOSE_DOCUMENT_INVALID';

/** Estrutura do descritor inválida (400 `SPOT_COMPOSE_DOCUMENT_INVALID`): `path` aponta o trecho, como `blocks[1]`. */
export class SpotComposeInvalidError extends Error {
  constructor(
    readonly path: string,
    message: string,
  ) {
    super(message);
    this.name = 'SpotComposeInvalidError';
  }
}

/** Lança a recusa de estrutura do descritor. */
export function composeInvalid(path: string, message: string): never {
  throw new SpotComposeInvalidError(path, message);
}

/**
 * Recusa de estrutura → 400 `{ code, message, details: { path } }`; recusa de regra (`SpotRuleError`) → 422, pelo
 * `spotErrorToHttp`; qualquer outro erro segue como veio.
 */
export function composeErrorToHttp(err: unknown): unknown {
  if (err instanceof SpotComposeInvalidError) {
    return new HttpException(
      { code: SPOT_COMPOSE_DOCUMENT_INVALID, message: err.message, details: { path: err.path } },
      HttpStatus.BAD_REQUEST,
    );
  }
  return spotErrorToHttp(err);
}
