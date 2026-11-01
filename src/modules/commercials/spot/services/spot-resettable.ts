import { DataSource } from 'typeorm';
import { McSpotCandidate } from '../entities/mc-spot-candidate.entity';
import { McSpotExecution } from '../entities/mc-spot-execution.entity';

/** Linha `clip` do ledger (exceto recusa antes do envio, custo 0): o envio pode ter saído. */
async function hasClipCall(dataSource: DataSource, candidateId: string): Promise<boolean> {
  const rows = (await dataSource.query(
    `SELECT 1 FROM "mc_provider_calls" WHERE "kind" = 'clip' AND "candidateId" = $1 AND "result" <> 'refused' LIMIT 1`,
    [candidateId],
  )) as unknown[];
  return rows.length > 0;
}

/**
 * Tomadas da rodada que podem sair de novo sem risco de cobrança dupla (D48): `failed`, sem id de
 * job, SEM envio registrado (`meta.submitted` falso) e sem linha `clip` no ledger. Envio que pode
 * ter saído nunca é reenviado, em nenhum fornecedor. Fonte única do `retry` e do `retryAvailable`.
 */
export async function findResettableTakes(
  dataSource: DataSource,
  versionId: string,
  round: number,
): Promise<Array<[McSpotCandidate, McSpotExecution]>> {
  const candidates = await dataSource
    .getRepository(McSpotCandidate)
    .findBy({ versionId, round, status: 'failed' });
  const out: Array<[McSpotCandidate, McSpotExecution]> = [];
  for (const candidate of candidates) {
    if (candidate.providerRequestId || !candidate.executionId) continue;
    const execution = await dataSource
      .getRepository(McSpotExecution)
      .findOneBy({ id: candidate.executionId });
    const sent = Boolean((execution?.meta as { submitted?: boolean } | null)?.submitted);
    if (execution && !sent && !(await hasClipCall(dataSource, candidate.id))) {
      out.push([candidate, execution]);
    }
  }
  return out;
}
