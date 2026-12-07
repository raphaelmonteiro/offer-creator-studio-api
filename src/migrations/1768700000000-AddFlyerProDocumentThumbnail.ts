import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Encarte Pro: `flyer_pro_documents."thumbnailUrl"`, a URL relativa da miniatura da primeira página (a tela inicial a
 * mostra nos cartões). Aditiva e idempotente: coluna nula e sem padrão, as linhas antigas ficam como estão (`null` até
 * a próxima exportação). Não toca `revision`, `updatedAt` nem nenhuma outra coluna.
 */
export class AddFlyerProDocumentThumbnail1768700000000 implements MigrationInterface {
  name = 'AddFlyerProDocumentThumbnail1768700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "flyer_pro_documents" ADD COLUMN IF NOT EXISTS "thumbnailUrl" varchar(512)`,
    );
  }

  /** Apaga só a coluna; os arquivos da miniatura em `uploads/flyer-pro/thumbnails/` ficam no disco. */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "flyer_pro_documents" DROP COLUMN IF EXISTS "thumbnailUrl"`,
    );
  }
}
