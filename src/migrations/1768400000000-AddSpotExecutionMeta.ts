import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * `mc_spot_executions.meta` (change spot-ator-unico, task 1.9; R8 da revisão): guarda as URLs de
 * upload enviadas ao fornecedor e o vínculo com a cotação, para a reentrega do submit levar o
 * MESMO corpo com a mesma `Idempotency-Key`. Coluna nula e sem default: linhas antigas intactas.
 */
export class AddSpotExecutionMeta1768400000000 implements MigrationInterface {
  name = 'AddSpotExecutionMeta1768400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "mc_spot_executions" ADD COLUMN "meta" jsonb`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "mc_spot_executions" DROP COLUMN "meta"`);
  }
}
