import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Modo "Compor a peça" (change 56-add-spot-compose-document): `mc_spot_compose_drafts`.
 *
 * Aditiva e idempotente; não toca `mc_spots` nem as outras tabelas do spot. `userId` apaga em cascata com o usuário, e
 * `spotId` (o vídeo criado a partir do rascunho, 62) volta a nulo se o spot for apagado. Os nomes de chave e de índice
 * são os da entidade `McSpotComposeDraft`, para o `synchronize` de desenvolvimento não ver diferença.
 */
export class CreateSpotComposeDrafts1768500000000 implements MigrationInterface {
  name = 'CreateSpotComposeDrafts1768500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "mc_spot_compose_drafts" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "userId" uuid NOT NULL,
        "title" varchar(120) NOT NULL,
        "tier" varchar(10) NOT NULL DEFAULT 'economico',
        "preset" varchar(16) NOT NULL DEFAULT 'apresenta',
        "format" varchar(8) NOT NULL,
        "document" jsonb NOT NULL,
        "revision" integer NOT NULL DEFAULT 1,
        "lastMutationId" uuid,
        "creationKey" uuid NOT NULL,
        "spotId" uuid,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_mc_spot_compose_drafts" PRIMARY KEY ("id"),
        CONSTRAINT "FK_mc_spot_compose_drafts_user" FOREIGN KEY ("userId")
          REFERENCES "users"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_mc_spot_compose_drafts_spot" FOREIGN KEY ("spotId")
          REFERENCES "mc_spots"("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_mc_spot_compose_drafts_creation_key" ON "mc_spot_compose_drafts" ("userId", "creationKey")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_mc_spot_compose_drafts_user_updated" ON "mc_spot_compose_drafts" ("userId", "updatedAt")`,
    );
  }

  /** Apaga os dois índices e a tabela; `mc_spots` e `users` ficam como estavam. */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_mc_spot_compose_drafts_user_updated"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_mc_spot_compose_drafts_creation_key"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "mc_spot_compose_drafts"`);
  }
}
