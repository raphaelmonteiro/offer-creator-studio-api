import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Bíblia do Personagem v0 (change spot-ator-unico, design 4.1): versões por kit
 * (`personagem@versão` = kitId + version) e vínculo da vista mestre ao candidato do kit.
 *
 * `down` apaga antes os candidatos `master_view` (ficariam órfãos sem a coluna).
 */
export class CreateCharacterBibleVersions1768100000000 implements MigrationInterface {
  name = 'CreateCharacterBibleVersions1768100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "mc_character_bible_versions" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "userId" uuid NOT NULL,
        "kitId" uuid NOT NULL REFERENCES "mc_character_kits"("id") ON DELETE RESTRICT,
        "version" int NOT NULL,
        "status" varchar(10) NOT NULL DEFAULT 'draft',
        "revision" int NOT NULL DEFAULT 1,
        "sheet" jsonb NOT NULL,
        "voiceId" text,
        "voiceDelivery" jsonb,
        "lexicon" jsonb NOT NULL DEFAULT '[]',
        "masterViewAssetId" uuid,
        "masterViewRoundId" uuid,
        "approvedAt" timestamptz,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_mc_bible_kit_version" UNIQUE ("kitId", "version"),
        CONSTRAINT "CHK_mc_bible_status" CHECK ("status" IN ('draft','approved','superseded'))
      )`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_mc_bible_one_draft" ON "mc_character_bible_versions" ("kitId") WHERE "status" = 'draft'`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_mc_bible_user" ON "mc_character_bible_versions" ("userId", "kitId")`,
    );
    await queryRunner.query(
      `ALTER TABLE "mc_kit_candidates" ADD COLUMN IF NOT EXISTS "bibleVersionId" uuid NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "mc_kit_candidates" WHERE "kind" = 'master_view'`);
    await queryRunner.query(
      `ALTER TABLE "mc_kit_candidates" DROP COLUMN IF EXISTS "bibleVersionId"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "mc_character_bible_versions"`);
  }
}
