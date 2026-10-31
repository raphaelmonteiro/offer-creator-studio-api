import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  aggregateSpotCosts,
  SpotCostRow,
  SpotCostsReport,
  SpotCostVersionRow,
} from '../domain/spot-admin-costs';

/** Linhas do ledger do mês (só chamadas de spot; imagens da Bíblia ficam sem `spotId`). */
export const SPOT_COSTS_SQL = `
SELECT c."spotId"::text AS "spotId", s.title, s."userId"::text AS "userId", s.tier,
       c."versionId"::text AS "versionId", c.kind, c.provider, c.model, c.result,
       c."providerRequestId", c."estimatedUsd"::text AS "estimatedUsd",
       c."actualUsd"::text AS "actualUsd", c."costSource", c.estimate,
       c."billableUnits"::text AS "billableUnits", c."candidateId"::text AS "candidateId"
  FROM mc_provider_calls c
  JOIN mc_spots s ON s.id = c."spotId"
 WHERE c."spotId" IS NOT NULL AND c."createdAt" >= $1 AND c."createdAt" < $2
 ORDER BY c."createdAt"`;

export const SPOT_COST_VERSIONS_SQL = `
SELECT id::text AS id, "spotId"::text AS "spotId", version, "ownCredits", rounds
  FROM mc_spot_versions WHERE "spotId"::text = ANY($1::text[])`;

/** Custo do `spot` em US$ por spot, versão e chamada (só admin; `GET admin/costs`, design 9.6). */
@Injectable()
export class SpotAdminCostsService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async monthly(range: { from: Date; to: Date }): Promise<SpotCostsReport> {
    const rows = (await this.dataSource.query(SPOT_COSTS_SQL, [
      range.from,
      range.to,
    ])) as SpotCostRow[];
    const spotIds = [...new Set(rows.map((r) => r.spotId))];
    const versions = spotIds.length
      ? ((await this.dataSource.query(SPOT_COST_VERSIONS_SQL, [spotIds])) as SpotCostVersionRow[])
      : [];
    return aggregateSpotCosts(rows, versions);
  }
}
