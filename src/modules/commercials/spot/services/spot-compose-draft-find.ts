import { DataSource } from 'typeorm';
import { McSpotComposeDraft } from '../entities/mc-spot-compose-draft.entity';

/**
 * O rascunho do usuário, ou `null`: a leitura de dono e de existência do `GET /drafts/:id` (rascunho de outro usuário vale
 * como inexistente). `SpotComposeDraftService.findOwned` a usa e responde 404; a vista do spot composto a usa e diz
 * `draftAvailable`.
 */
export function findOwnedDraft(
  dataSource: DataSource,
  userId: string,
  id: string,
): Promise<McSpotComposeDraft | null> {
  return dataSource.getRepository(McSpotComposeDraft).findOneBy({ id, userId });
}
