import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { overrideEnv } from '../../../shared/testing/e2e-app';
import { TemplateScenesGcRunner } from '../../../shared/gc/template-scenes-gc.runner';
import { UploadsGcService } from '../../../shared/gc/uploads-gc.service';

/**
 * Uma varredura do GC de uploads em dry-run (`GC_DRY_RUN=true`, nada é apagado nem marcado) com o relógio em `now`, sobre o
 * banco do e2e: devolve o que ela escolheria (`would_delete` do log estruturado), com o asset e o motivo.
 */
export async function gcWouldDelete(
  dataSource: DataSource,
  now: Date,
): Promise<Array<{ assetId: string; reason: string }>> {
  const restore = overrideEnv({ GC_DRY_RUN: 'true' });
  const log = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  try {
    const gc = new UploadsGcService(dataSource, new ConfigService({}), {
      run: jest.fn(),
    } as unknown as TemplateScenesGcRunner);
    await gc.runOnce(now);
    return log.mock.calls
      .map((call) => String(call[0]))
      .filter((line) => line.includes('"would_delete"'))
      .map((line) => JSON.parse(line) as { assetId: string; reason: string })
      .map(({ assetId, reason }) => ({ assetId, reason }));
  } finally {
    log.mockRestore();
    restore();
  }
}
