import { withTimeout } from '../../../shared/async/with-timeout';
import type { PhotoMeasure } from '../domain/flyer-pro-photo-measure';
import type { ImageVerdict } from '../providers/flyer-pro-enrich.port';
import type { FlyerProPhotoMeasureService } from '../services/flyer-pro-photo-measure.service';
import type { PhaseWork } from './flyer-pro-enrich.types';

/**
 * A medida das fotos que o lote vai aplicar (change 71), lida depois da chamada ao provedor e fora do prazo dela: a
 * medida que falha ou demora não impede a foto nem repete uma chamada paga.
 */

/** Teto da medida de um lote: passado ele, as fotos são aplicadas sem medida. */
export const PHOTO_MEASURE_BATCH_TIMEOUT_MS = 30_000;

export type PhotoMeasurer = Pick<FlyerProPhotoMeasureService, 'measure'>;

const appliedPhotoIdsOf = (verdict: ImageVerdict): string[] =>
  verdict.action === 'apply' ? [verdict.photo.galleryImageId] : [];

/** A medida por id de foto; vazia quando o pedido falha ou passa do prazo. */
async function measuresOf(
  ids: string[],
  measurer: PhotoMeasurer,
  warn: (message: string) => void,
): Promise<Map<string, PhotoMeasure | null>> {
  try {
    const entries = await withTimeout(measurer.measure(ids), PHOTO_MEASURE_BATCH_TIMEOUT_MS);
    if (entries !== 'timeout') {
      return new Map(entries.map((entry) => [entry.galleryImageId, entry.measure]));
    }
    warn(`A medida de ${ids.length} fotos passou do prazo; aplicadas sem medida`);
  } catch (error) {
    warn(`A medida de ${ids.length} fotos falhou; aplicadas sem medida: ${String(error)}`);
  }
  return new Map();
}

/**
 * O trabalho do lote com a medida em cada veredito `apply`. Sem `autoApply` nenhuma foto é aplicada, então nada se mede;
 * as outras fases passam como vieram.
 */
export async function withPhotoMeasures(
  work: PhaseWork | null,
  autoApply: boolean,
  measurer: PhotoMeasurer,
  warn: (message: string) => void,
): Promise<PhaseWork | null> {
  if (!autoApply || work?.phase !== 'image_match') return work;
  const ids = work.verdicts.flatMap(appliedPhotoIdsOf);
  if (ids.length === 0) return work;
  const measures = await measuresOf(ids, measurer, warn);
  const verdicts = work.verdicts.map((verdict) =>
    verdict.action === 'apply'
      ? { ...verdict, measure: measures.get(verdict.photo.galleryImageId) ?? null }
      : verdict,
  );
  return { ...work, verdicts };
}
