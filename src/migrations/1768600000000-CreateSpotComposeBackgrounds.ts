import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Fundo por IA do modo "Compor a peça" (change 58-add-spot-compose-background): `mc_spot_compose_backgrounds`.
 *
 * Aditiva e idempotente; não toca `mc_spot_compose_drafts` nem as outras tabelas do spot. Apagar o rascunho ou o usuário
 * apaga as gerações (`ON DELETE CASCADE`). Os nomes de chave, de índice e do check são os da entidade
 * `McSpotComposeBackground`, para o `synchronize` de desenvolvimento não ver diferença.
 */
export class CreateSpotComposeBackgrounds1768600000000 implements MigrationInterface {
  name = 'CreateSpotComposeBackgrounds1768600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "mc_spot_compose_backgrounds" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "userId" uuid NOT NULL,
        "draftId" uuid NOT NULL,
        "requestKey" uuid NOT NULL,
        "format" varchar(8) NOT NULL,
        "prompt" varchar(300) NOT NULL,
        "status" varchar(12) NOT NULL DEFAULT 'generating',
        "failureCode" varchar(40),
        "imageUrl" text,
        "thumbUrl" text,
        "width" integer,
        "height" integer,
        "provider" varchar(12),
        "model" text,
        "estimatedUsd" numeric(12,6) NOT NULL DEFAULT '0',
        "actualUsd" numeric(12,6),
        "paidCallStartedAt" timestamptz,
        "ledgerCallId" uuid,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "finishedAt" timestamptz,
        CONSTRAINT "PK_mc_spot_compose_backgrounds" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_mc_spot_compose_backgrounds_status" CHECK ("status" IN ('generating', 'ready', 'failed')),
        CONSTRAINT "FK_mc_spot_compose_backgrounds_user" FOREIGN KEY ("userId")
          REFERENCES "users"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_mc_spot_compose_backgrounds_draft" FOREIGN KEY ("draftId")
          REFERENCES "mc_spot_compose_drafts"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_mc_spot_compose_backgrounds_request_key" ON "mc_spot_compose_backgrounds" ("draftId", "requestKey")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_mc_spot_compose_backgrounds_draft_created" ON "mc_spot_compose_backgrounds" ("draftId", "createdAt")`,
    );
  }

  /** Apaga os dois índices e a tabela, e com ela todas as gerações de fundo; o rascunho e o usuário ficam como estavam. */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_mc_spot_compose_backgrounds_draft_created"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_mc_spot_compose_backgrounds_request_key"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "mc_spot_compose_backgrounds"`);
  }
}
