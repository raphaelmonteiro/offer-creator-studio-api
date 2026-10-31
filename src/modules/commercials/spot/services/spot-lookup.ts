import { NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { McSpot } from '../entities/mc-spot.entity';
import { McSpotVersion } from '../entities/mc-spot-version.entity';

/** Spot do usuário; de outro usuário ou inexistente responde igual (404, sem revelar existência). */
export async function findOwnedSpot(
  dataSource: DataSource,
  userId: string,
  id: string,
): Promise<McSpot> {
  const spot = await dataSource.getRepository(McSpot).findOneBy({ id, userId });
  if (!spot) {
    throw new NotFoundException({ code: 'SPOT_NOT_FOUND', message: 'Vídeo não encontrado.' });
  }
  return spot;
}

/** Versão corrente do spot (a que os comandos editam). */
export async function currentVersionOf(
  dataSource: DataSource,
  spot: McSpot,
): Promise<McSpotVersion> {
  const version = await dataSource
    .getRepository(McSpotVersion)
    .findOneBy({ id: spot.currentVersionId as string });
  if (!version) {
    throw new NotFoundException({
      code: 'SPOT_VERSION_NOT_FOUND',
      message: 'Versão não encontrada.',
    });
  }
  return version;
}
