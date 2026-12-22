import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A medida da foto (change 71-scale-flyer-pro-product-photos): no item do encarte (`imageMeasure`, o que o desenho usa)
 * e na foto da Galeria (`measure`, a caixa e o fundo, medidos uma vez por foto).
 *
 * Só acrescenta duas colunas `jsonb` opcionais e sem padrão: nenhuma linha é preenchida nem muda. É idempotente, porque a
 * coluna da Galeria também nasce na subida do app (`GalleryService.onModuleInit`, que é quem cria a tabela); por isso o
 * `IF EXISTS` da tabela da Galeria, que num banco novo pode ainda não existir.
 */
export class AddPhotoMeasure1768900000000 implements MigrationInterface {
  name = 'AddPhotoMeasure1768900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "flyer_pro_items" ADD COLUMN IF NOT EXISTS "imageMeasure" jsonb`,
    );
    await queryRunner.query(
      `ALTER TABLE IF EXISTS "gallery_images" ADD COLUMN IF NOT EXISTS "measure" jsonb`,
    );
  }

  /** Tira só as duas colunas; as medidas gravadas se perdem e podem ser refeitas a partir das fotos. */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE IF EXISTS "gallery_images" DROP COLUMN IF EXISTS "measure"`,
    );
    await queryRunner.query(`ALTER TABLE "flyer_pro_items" DROP COLUMN IF EXISTS "imageMeasure"`);
  }
}
