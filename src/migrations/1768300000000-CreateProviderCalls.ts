import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Ledger por chamada paga (change spot-ator-unico, design 4.3): uma linha por chamada a
 * fornecedor, ligada a versão/execução/candidato (spot) ou a kit/versão da Bíblia (imagens).
 */
export class CreateProviderCalls1768300000000 implements MigrationInterface {
  name = 'CreateProviderCalls1768300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "mc_provider_calls" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "userId" uuid NOT NULL,
        "spotId" uuid, "versionId" uuid, "candidateId" uuid, "executionId" uuid,
        "kitId" uuid, "bibleVersionId" uuid, "quoteId" uuid,
        "kind" varchar(12) NOT NULL,
        "provider" varchar(12) NOT NULL,
        "model" text NOT NULL,
        "attempt" int NOT NULL DEFAULT 1,
        "result" varchar(10) NOT NULL DEFAULT 'pending',
        "failureCode" varchar(40),
        "providerRequestId" text,
        "estimatedUsd" numeric(12,6) NOT NULL DEFAULT 0,
        "actualUsd" numeric(12,6),
        "costSource" varchar(20) NOT NULL DEFAULT 'tariff',
        "estimate" boolean NOT NULL DEFAULT true,
        "billableUnits" numeric(14,6),
        "billedSeconds" numeric(10,3),
        "meta" jsonb,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "settledAt" timestamptz
      )`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_mc_calls_exec_attempt" ON "mc_provider_calls" ("executionId", "kind", "attempt") WHERE "executionId" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_mc_calls_version" ON "mc_provider_calls" ("versionId")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_mc_calls_month" ON "mc_provider_calls" ("createdAt")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "mc_provider_calls"`);
  }
}
