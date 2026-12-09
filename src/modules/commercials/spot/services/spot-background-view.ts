import { backgroundFailureMessage } from '../domain/spot-background-failure-message';
import type { McSpotComposeBackground } from '../entities/mc-spot-compose-background.entity';

/** Uma tentativa de fundo como as rotas a devolvem (contrato da 58); nunca a entidade (provedor, custo e marcas ficam de fora). */
export interface SpotBackgroundView {
  id: string;
  status: McSpotComposeBackground['status'];
  format: McSpotComposeBackground['format'];
  prompt: string;
  parentId: string | null;
  imageUrl: string | null;
  thumbUrl: string | null;
  width: number | null;
  height: number | null;
  failureCode: McSpotComposeBackground['failureCode'];
  failureMessage: string | null;
  createdAt: Date;
}

export function backgroundView(row: McSpotComposeBackground): SpotBackgroundView {
  return {
    id: row.id,
    status: row.status,
    format: row.format,
    prompt: row.prompt,
    parentId: row.parentId,
    imageUrl: row.imageUrl,
    thumbUrl: row.thumbUrl,
    width: row.width,
    height: row.height,
    failureCode: row.failureCode,
    failureMessage: row.failureCode ? backgroundFailureMessage(row.failureCode) : null,
    createdAt: row.createdAt,
  };
}
