import { HttpException, HttpStatus } from '@nestjs/common';
import { SpotRuleError } from './spot-errors';

export const SPOT_COMPOSED_ART_USED = 'SPOT_COMPOSED_ART_USED';
export const SPOT_COMPOSED_ART_NOT_FOUND = 'SPOT_COMPOSED_ART_NOT_FOUND';

/** O `uploadId` já serviu a uma operação (422, D-19): cada arte recapturada vale uma vez. */
export const composedArtUsed = (): SpotRuleError =>
  new SpotRuleError(SPOT_COMPOSED_ART_USED, 'Esta arte já foi usada. Mude o preço de novo.');

/** O `uploadId` não existe, é de outro usuário ou de outro spot (404, sem dizer qual dos três). */
export const composedArtNotFound = (): HttpException =>
  new HttpException(
    {
      code: SPOT_COMPOSED_ART_NOT_FOUND,
      message: 'Esta arte não foi encontrada. Mude o preço de novo.',
    },
    HttpStatus.NOT_FOUND,
  );
