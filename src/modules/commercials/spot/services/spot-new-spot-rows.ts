import type { EntityManager } from 'typeorm';
import type { CommercialsService } from '../../commercials.service';
import type { McCharacterKit } from '../../entities/mc-character-kit.entity';
import { SPOT_DOCUMENT_SCHEMA_VERSION, SpotDocument } from '../domain/spot-document';
import type { McCharacterBibleVersion } from '../entities/mc-character-bible-version.entity';
import { McSpot, SpotMode, SpotTier } from '../entities/mc-spot.entity';
import { McSpotVersion } from '../entities/mc-spot-version.entity';

/** O que a criação de um spot grava: o dono, o título, o personagem fixado, a qualidade, o modo e o documento da versão 1. */
export interface NewSpotRows {
  userId: string;
  title: string;
  kit: McCharacterKit;
  bible: McCharacterBibleVersion;
  tier: SpotTier;
  mode: SpotMode;
  document: SpotDocument;
  /** O que o evento de criação guarda além da versão e da ficha (o rascunho de que o vídeo nasceu, por exemplo). */
  eventDetail?: Record<string, unknown>;
}

/**
 * Spot + versão 1 em `draft` + evento de criação, no `manager` da transação de quem chama (nada fica pela metade). É o
 * que `POST /commercials/spots` e a criação do vídeo do "Compor a peça" gravam; nenhum dos dois chama fornecedor.
 */
export async function insertNewSpot(
  manager: EntityManager,
  commercials: Pick<CommercialsService, 'appendEvent'>,
  args: NewSpotRows,
): Promise<{ spot: McSpot; version: McSpotVersion }> {
  const { userId, kit, bible } = args;
  const savedSpot = await manager.save(
    manager.create(McSpot, {
      userId,
      title: args.title.trim(),
      kitId: kit.id,
      bibleVersion: bible.version,
      bibleVersionId: bible.id,
      tier: args.tier,
      mode: args.mode,
      status: 'draft',
    }),
  );
  const savedVersion = await manager.save(
    manager.create(McSpotVersion, {
      spotId: savedSpot.id,
      version: 1,
      origin: 'create',
      status: 'draft',
      schemaVersion: SPOT_DOCUMENT_SCHEMA_VERSION,
      document: args.document as unknown as Record<string, unknown>,
    }),
  );
  savedSpot.currentVersionId = savedVersion.id;
  await manager.save(savedSpot);
  await commercials.appendEvent(manager, {
    userId,
    refKind: 'spot',
    refId: savedSpot.id,
    kind: 'transition',
    fromStatus: null,
    toStatus: 'draft',
    detail: { version: 1, bibleVersion: bible.version, ...args.eventDetail },
  });
  return { spot: savedSpot, version: savedVersion };
}
