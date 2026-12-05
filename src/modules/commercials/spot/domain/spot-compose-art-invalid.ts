export const SPOT_COMPOSE_ART_INVALID = 'SPOT_COMPOSE_ART_INVALID';

/** Arquivo da arte que não é uma PNG do tamanho do formato, ou passa do limite (400 `SPOT_COMPOSE_ART_INVALID`). */
export class SpotComposeArtInvalidError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SpotComposeArtInvalidError';
  }
}

/** Lança a recusa de forma da arte. */
export function composeArtInvalid(message: string): never {
  throw new SpotComposeArtInvalidError(message);
}
