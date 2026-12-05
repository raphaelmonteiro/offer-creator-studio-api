import { HttpException, HttpStatus } from '@nestjs/common';
import { SPOT_COMPOSE_ART_INVALID, SpotComposeArtInvalidError } from './spot-compose-art-invalid';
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
 * Recusa de estrutura → 400 `{ code, message, details: { path } }`; arte que não é PNG do tamanho do formato → 400
 * `SPOT_COMPOSE_ART_INVALID`; recusa de regra (`SpotRuleError`) → 422, pelo `spotErrorToHttp`; qualquer outro erro
 * segue como veio.
 */
export function composeErrorToHttp(err: unknown): unknown {
  if (err instanceof SpotComposeArtInvalidError) {
    return new HttpException(
      { code: SPOT_COMPOSE_ART_INVALID, message: err.message },
      HttpStatus.BAD_REQUEST,
    );
  }
  if (err instanceof SpotComposeInvalidError) {
    return new HttpException(
      { code: SPOT_COMPOSE_DOCUMENT_INVALID, message: err.message, details: { path: err.path } },
      HttpStatus.BAD_REQUEST,
    );
  }
  return spotErrorToHttp(err);
}
