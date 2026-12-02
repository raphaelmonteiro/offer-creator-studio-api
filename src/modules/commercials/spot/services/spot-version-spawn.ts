import { ConflictException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { EntityManager } from 'typeorm';
import { SPOT_DOCUMENT_SCHEMA_VERSION, SpotDocument } from '../domain/spot-document';
import { McSpot } from '../entities/mc-spot.entity';
import { McSpotVersion, SpotVersionOrigin } from '../entities/mc-spot-version.entity';

export interface SpawnVersionArgs {
  spot: McSpot;
  base: McSpotVersion;
  origin: SpotVersionOrigin;
  document: SpotDocument;
  status: 'draft' | 'approved';
  expectedRevision: number;
  /** Créditos cobrados nesta versão (a cotação confirmada); `0` em `set_region`. */
  credits: number;
  /** `set_region` herda o roteiro compilado; as operações de fala começam sem ele. */
  inherit?: Pick<McSpotVersion, 'compiled' | 'compileHash'>;
  versionId?: string;
}

/**
 * Cria a versão N+1 (nunca altera a anterior, que segue imutável) e a torna a corrente do spot.
 * Trava a linha do spot e confere a revisão (409 `REVISION_CONFLICT`, nada é criado); dois
 * comandos simultâneos pelo mesmo número de versão batem no UNIQUE e o segundo desfaz tudo.
 */
export async function spawnNextVersion(
  manager: EntityManager,
  args: SpawnVersionArgs,
): Promise<McSpotVersion> {
  const locked = await manager.findOneOrFail(McSpot, {
    where: { id: args.spot.id },
    lock: { mode: 'pessimistic_write' },
  });
  if (locked.revision !== args.expectedRevision || locked.currentVersionId !== args.base.id) {
    throw new ConflictException({
      code: 'REVISION_CONFLICT',
      message: 'O vídeo foi alterado em outra aba. Recarregue e tente de novo.',
      details: { currentRevision: locked.revision },
    });
  }
  const version = await manager.save(
    manager.create(McSpotVersion, {
      id: args.versionId ?? randomUUID(),
      spotId: args.spot.id,
      version: args.base.version + 1,
      parentVersionId: args.base.id,
      origin: args.origin,
      status: args.status,
      schemaVersion: SPOT_DOCUMENT_SCHEMA_VERSION,
      document: args.document as unknown as Record<string, unknown>,
      compiled: args.inherit?.compiled ?? null,
      compileHash: args.inherit?.compileHash ?? null,
      rounds: args.inherit ? 1 : 0,
      ownCredits: args.credits,
      accumulatedCredits: args.base.accumulatedCredits + args.credits,
    }),
  );
  await manager.update(McSpot, { id: args.spot.id }, { currentVersionId: version.id });
  return version;
}
