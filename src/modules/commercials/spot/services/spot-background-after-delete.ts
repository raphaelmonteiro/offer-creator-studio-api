import { Injectable } from '@nestjs/common';
import { SpotBackgroundFilesService } from './spot-background-files.service';
import type { SpotComposeDraftAfterDelete } from './spot-compose-tokens';

/**
 * Depois de apagar o rascunho (ponto `SPOT_COMPOSE_DRAFT_AFTER_DELETE` da 56, change 58): apaga a pasta
 * `uploads/commercials/spot-compose/<rascunho>/` com as imagens e miniaturas dos fundos gerados. As linhas das gerações
 * saem junto com o rascunho (`ON DELETE CASCADE`); uma geração em voo que termina depois não acha a linha e não grava arquivo.
 * Pasta ausente não é erro, e uma falha daqui só vai para o log do `DELETE` (o 200 não muda).
 */
@Injectable()
export class SpotBackgroundAfterDelete implements SpotComposeDraftAfterDelete {
  constructor(private readonly files: SpotBackgroundFilesService) {}

  afterDelete(draftId: string): Promise<void> {
    return this.files.removeDraftFolder(draftId);
  }
}
