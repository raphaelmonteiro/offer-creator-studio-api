import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Clients: add a `cards` jsonb column holding the client's card LIBRARY — an array of named,
 * reusable Encarte Pro cards (`{ id, name, theme, fonts }`), the sibling of `footers` and `headers`.
 * Opaque on the server.
 *
 * Additive and idempotent: nullable and with no default, so existing rows stay compatible (null
 * reads as an empty library). It touches no other column and no other row value.
 */
export class AddCardsLibraryToClients1768800000000 implements MigrationInterface {
  name = 'AddCardsLibraryToClients1768800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "clients" ADD COLUMN IF NOT EXISTS "cards" jsonb`);
  }

  /** Drops only the column; the cards it held are lost with it. */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "clients" DROP COLUMN IF EXISTS "cards"`);
  }
}
