import { NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { McSpot } from '../entities/mc-spot.entity';
import { McSpotVersion } from '../entities/mc-spot-version.entity';
import { SpotDocument } from '../domain/spot-document';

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

/**
 * Região da versão 1: a que gerou o `start_image` do personagem em arte `art_as_is` (B7 da QA-r3).
 * A versão base é a própria versão 1 na maioria dos casos (sem consulta extra).
 */
export async function initialRegionOf(
  dataSource: DataSource,
  base: McSpotVersion,
  baseRegion: SpotDocument['region'],
): Promise<SpotDocument['region']> {
  if (base.version === 1) return baseRegion;
  const first = await dataSource
    .getRepository(McSpotVersion)
    .findOneBy({ spotId: base.spotId, version: 1 });
  return first ? (first.document as unknown as SpotDocument).region : baseRegion;
}
