import { DataSource } from 'typeorm';

const WAIT_STEP_MS = 50;
const WAIT_LIMIT_MS = 20_000;

/**
 * Segura a linha de `animation_assets` do `uploadId` numa transação à parte (`SELECT … FOR UPDATE`): quem tentar gravar o
 * uso único espera. Devolve a função que solta a linha.
 */
export async function holdUploadRow(dataSource: DataSource, uploadId: string) {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  await runner.query('SELECT 1 FROM animation_assets WHERE id = $1 FOR UPDATE', [uploadId]);
  return async () => {
    await runner.rollbackTransaction();
    await runner.release();
  };
}

/** Espera até `count` gravações de `animation_assets` estarem paradas numa trava de linha (o `pg_stat_activity` do banco do teste). */
export async function waitForBlockedWriters(dataSource: DataSource, count: number): Promise<void> {
  const deadline = Date.now() + WAIT_LIMIT_MS;
  while (Date.now() < deadline) {
    const [row] = await dataSource.query(
      `SELECT count(*)::int AS blocked FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock'
          AND query ILIKE 'UPDATE "animation_assets"%'`,
    );
    if (row.blocked >= count) return;
    await new Promise((resolve) => setTimeout(resolve, WAIT_STEP_MS));
  }
  throw new Error(`Menos de ${count} gravações do uso único pararam na trava da arte.`);
}
