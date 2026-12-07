import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * O chat do fundo: `parentId` diz de qual fundo gerado um ajuste partiu (nulo no fundo criado do zero). Aditiva e
 * idempotente; sem chave estrangeira, porque as gerações de um rascunho só são apagadas juntas.
 */
export class AddSpotComposeBackgroundParent1768700000000 implements MigrationInterface {
  name = 'AddSpotComposeBackgroundParent1768700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "mc_spot_compose_backgrounds" ADD COLUMN IF NOT EXISTS "parentId" uuid`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "mc_spot_compose_backgrounds" DROP COLUMN IF EXISTS "parentId"`,
    );
  }
}
