import { NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { McCharacterKit } from '../../entities/mc-character-kit.entity';
import { SpotRuleError } from '../domain/spot-errors';
import { McSpot } from '../entities/mc-spot.entity';
import { McCharacterBibleVersion } from '../entities/mc-character-bible-version.entity';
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

/** Código e texto do 404 de kit ou ficha de personagem inexistente (ou de outro usuário): o mesmo em todos os fluxos do spot. */
export const BIBLE_NOT_FOUND_ERROR = {
  code: 'BIBLE_NOT_FOUND',
  message: 'Personagem não encontrado.',
} as const;

/** Kit do usuário; de outro usuário ou inexistente responde igual (`null`, sem revelar existência). */
export async function findOwnedKit(
  dataSource: DataSource,
  userId: string,
  kitId: string,
): Promise<McCharacterKit | null> {
  const kit = await dataSource.getRepository(McCharacterKit).findOneBy({ id: kitId });
  return kit && kit.userId === userId ? kit : null;
}

/** A versão da ficha de um kit do usuário; kit de outro usuário, kit ou versão inexistente respondem igual (`null`). */
export async function findOwnedBible(
  dataSource: DataSource,
  userId: string,
  kitId: string,
  version: number,
): Promise<McCharacterBibleVersion | null> {
  const kit = await findOwnedKit(dataSource, userId, kitId);
  if (!kit) return null;
  return dataSource.getRepository(McCharacterBibleVersion).findOneBy({ kitId: kit.id, version });
}

/** A ficha do personagem que o vídeo usaria não está pronta (422 `BIBLE_NOT_APPROVED`), com o `kitId` em `details`. */
export function bibleNotApproved(kitId: string): SpotRuleError {
  return new SpotRuleError(
    'BIBLE_NOT_APPROVED',
    'Aprove a Bíblia do personagem antes de criar um vídeo com ele.',
    { kitId },
  );
}
