import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Formato `spot` (change spot-ator-unico, design 4.2): spot, versões, candidatos (N=2 por
 * rodada), execuções assíncronas e cotações. `mc_scenes`/`mc_steps`/`mc_projects` ficam intactos.
 */
export class CreateSpots1768200000000 implements MigrationInterface {
  name = 'CreateSpots1768200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "mc_spots" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "userId" uuid NOT NULL,
        "title" varchar(120) NOT NULL,
        "kitId" uuid NOT NULL REFERENCES "mc_character_kits"("id") ON DELETE RESTRICT,
        "bibleVersion" int NOT NULL,
        "bibleVersionId" uuid NOT NULL,
        "tier" varchar(10) NOT NULL,
        "mode" varchar(10) NOT NULL,
        "currentVersionId" uuid,
        "status" varchar(20) NOT NULL,
        "revision" int NOT NULL DEFAULT 1,
        "adminAlertedAt" timestamptz,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now()
      )`);
    await queryRunner.query(
      `CREATE INDEX "IDX_mc_spots_user" ON "mc_spots" ("userId", "status", "createdAt" DESC)`,
    );
    await queryRunner.query(`
      CREATE TABLE "mc_spot_versions" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "spotId" uuid NOT NULL REFERENCES "mc_spots"("id") ON DELETE CASCADE,
        "version" int NOT NULL,
        "parentVersionId" uuid,
        "origin" varchar(24) NOT NULL,
        "status" varchar(20) NOT NULL DEFAULT 'draft',
        "schemaVersion" int NOT NULL,
        "document" jsonb NOT NULL,
        "compiled" jsonb,
        "compileHash" varchar(64),
        "failure" jsonb,
        "rounds" int NOT NULL DEFAULT 0,
        "chosenCandidateId" uuid,
        "deliveredAssetId" uuid,
        "deliveries" jsonb NOT NULL DEFAULT '[]',
        "vetoCount" int NOT NULL DEFAULT 0,
        "ownCredits" int NOT NULL DEFAULT 0,
        "accumulatedCredits" int NOT NULL DEFAULT 0,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "finalizedAt" timestamptz,
        CONSTRAINT "UQ_mc_spot_version" UNIQUE ("spotId", "version")
      )`);
    await queryRunner.query(`
      CREATE TABLE "mc_spot_candidates" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "spotId" uuid NOT NULL REFERENCES "mc_spots"("id") ON DELETE CASCADE,
        "versionId" uuid NOT NULL REFERENCES "mc_spot_versions"("id") ON DELETE CASCADE,
        "round" int NOT NULL,
        "idx" int NOT NULL,
        "engineKey" varchar(24) NOT NULL,
        "engineModel" text NOT NULL,
        "engineVersion" text,
        "resolution" varchar(8),
        "aspectRatio" varchar(8),
        "seed" bigint,
        "variant" varchar(24) NOT NULL,
        "promptText" text,
        "status" varchar(12) NOT NULL DEFAULT 'pending',
        "providerRequestId" text,
        "executionId" uuid,
        "assetId" uuid,
        "measured" jsonb,
        "framing" jsonb,
        "inspection" jsonb,
        "vetoes" text[] NOT NULL DEFAULT '{}',
        "chosen" boolean NOT NULL DEFAULT false,
        "failure" jsonb,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_mc_spot_candidate_slot" UNIQUE ("versionId", "round", "idx")
      )`);
    await queryRunner.query(
      `CREATE INDEX "IDX_mc_spot_candidates_spot" ON "mc_spot_candidates" ("spotId")`,
    );
    await queryRunner.query(`
      CREATE TABLE "mc_spot_executions" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "spotId" uuid NOT NULL REFERENCES "mc_spots"("id") ON DELETE CASCADE,
        "versionId" uuid NOT NULL REFERENCES "mc_spot_versions"("id") ON DELETE CASCADE,
        "kind" varchar(16) NOT NULL,
        "round" int,
        "candidateId" uuid,
        "beatId" uuid,
        "inputHash" varchar(64) NOT NULL,
        "status" varchar(14) NOT NULL DEFAULT 'queued',
        "attempt" int NOT NULL DEFAULT 1,
        "errorCode" varchar(40),
        "errorMessage" text,
        "providerRequestId" text,
        "resultAssetId" uuid,
        "queuedAt" timestamptz NOT NULL DEFAULT now(),
        "startedAt" timestamptz,
        "finishedAt" timestamptz
      )`);
    await queryRunner.query(
      `CREATE INDEX "IDX_mc_spot_exec_version" ON "mc_spot_executions" ("versionId", "kind", "status")`,
    );
    await queryRunner.query(`
      CREATE TABLE "mc_spot_quotes" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "spotId" uuid NOT NULL REFERENCES "mc_spots"("id") ON DELETE CASCADE,
        "userId" uuid NOT NULL,
        "baseVersionId" uuid NOT NULL,
        "operation" varchar(24) NOT NULL,
        "params" jsonb NOT NULL,
        "paramsHash" varchar(64) NOT NULL,
        "expectedRevision" int NOT NULL,
        "credits" int NOT NULL,
        "estimatedUsd" numeric(12,6) NOT NULL,
        "etaSeconds" int NOT NULL,
        "blocked" jsonb,
        "expiresAt" timestamptz NOT NULL,
        "confirmedAt" timestamptz,
        "resultVersionId" uuid,
        "createdAt" timestamptz NOT NULL DEFAULT now()
      )`);
    await queryRunner.query(
      `CREATE INDEX "IDX_mc_spot_quotes_spot" ON "mc_spot_quotes" ("spotId", "createdAt" DESC)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "mc_spot_quotes"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "mc_spot_executions"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "mc_spot_candidates"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "mc_spot_versions"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "mc_spots"`);
  }
}
