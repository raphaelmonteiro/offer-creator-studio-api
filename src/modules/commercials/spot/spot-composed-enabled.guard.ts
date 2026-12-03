import { CanActivate, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { isSpotFormatEnabled } from '../domain/mc-pipeline.config';
import { parseSpotConfig } from './domain/spot-engine-config';

/**
 * Flag do modo "Compor a peça" (D-19): sem `MC_SPOT_COMPOSED_ENABLED=true`, ou sem o token `spot` em
 * `MC_FORMATS`, a rota responde 404 `SPOT_COMPOSED_DISABLED`, sem efeito no banco. Roda depois do
 * `JwtAuthGuard` (401) e do `McEnabledGuard` (404 `MC_DISABLED`); a flag é lida a cada requisição.
 */
@Injectable()
export class SpotComposedEnabledGuard implements CanActivate {
  canActivate(): boolean {
    if (!parseSpotConfig().composedEnabled || !isSpotFormatEnabled()) {
      throw new HttpException(
        { code: 'SPOT_COMPOSED_DISABLED', message: 'Recurso não disponível' },
        HttpStatus.NOT_FOUND,
      );
    }
    return true;
  }
}
