import { DataSource, EntityManager } from 'typeorm';
import { McKitStyle } from '../../modules/commercials/domain/mc-kit-identity';
import { McKitStatus } from '../../modules/commercials/domain/mc-state-machines';
import { McCharacterKit } from '../../modules/commercials/entities/mc-character-kit.entity';
import { McCharacterBibleVersion } from '../../modules/commercials/spot/entities/mc-character-bible-version.entity';
import { Mascot } from '../../modules/mascots/entities/mascot.entity';
import { AnimationAsset } from '../media-assets/animation-asset.entity';
import { SeedFileTarget } from './e2e-seed-scenes';
import { writeSeedPng } from './spot-compose-seed-files.testutil';
import { SeedKitArt, seedKitArtPng } from './spot-compose-seed-kit-art.testutil';

interface KitSpec {
  art: SeedKitArt;
  mascotName: string;
  style: McKitStyle;
  subject: string;
  traits: string[];
  colors: string[];
}

/** Os 3 kits da semente: fundo liso, fundo não liso e cabeção 3D (os casos de recorte e de proporção do personagem). */
export const SPOT_COMPOSE_KIT_SPECS: KitSpec[] = [
  {
    art: 'plain',
    mascotName: 'Dona Clara',
    style: 'cartoon_2d',
    subject: 'A cartoon cheerful woman with a green apron',
    traits: ['cheerful woman', 'green apron', 'short brown hair'],
    colors: ['#166534', '#F1C27D'],
  },
  {
    art: 'textured',
    mascotName: 'Seu Zé',
    style: 'cartoon_2d',
    subject: 'A cartoon friendly man with a red shirt',
    traits: ['friendly man', 'red shirt', 'moustache'],
    colors: ['#D7261E', '#C68642'],
  },
  {
    art: 'bobblehead',
    mascotName: 'Cabeção',
    style: '3d_render',
    subject: 'A 3D bobblehead character with an oversized head',
    traits: ['oversized head', 'short body', 'purple shirt'],
    colors: ['#6A1B9A', '#E0AC69'],
  },
];

export interface SeededSpotKit {
  art: SeedKitArt;
  mascotName: string;
  mascotId: string;
  kitId: string;
  bibleVersionId: string;
  /** A ficha (identidade) e a vista mestre, as duas linhas de `animation_assets`. */
  assetIds: [string, string];
}

async function insertAsset(
  manager: EntityManager,
  data: { userId: string; kind: 'kit_reference' | 'kit_candidate'; name: string; fileUrl: string },
): Promise<string> {
  const assets = manager.getRepository(AnimationAsset);
  const saved = await assets.save(
    assets.create({
      ...data,
      status: 'approved',
      origin: 'imported',
      mimeType: 'image/png',
      width: 768,
      height: 1024,
    }),
  );
  return saved.id;
}

/** O dono, o sufixo dos nomes e as URLs dos dois PNGs do kit que está sendo semeado. */
interface KitContext {
  userId: string;
  suffix: string;
  files: { ficha: string; masterView: string };
}

async function findOrCreateMascot(
  manager: EntityManager,
  spec: KitSpec,
  ctx: KitContext,
): Promise<Mascot> {
  const { userId, suffix } = ctx;
  const sourceImageUrl = ctx.files.ficha;
  const mascots = manager.getRepository(Mascot);
  const name = suffix ? `${spec.mascotName} ${suffix}` : spec.mascotName;
  const found = await mascots.findOneBy({ userId, name });
  if (found) return found;
  return mascots.save(
    mascots.create({
      userId,
      name,
      sourceImageUrl,
      status: 'ready',
      rightsConfirmedAt: new Date(),
    }),
  );
}

async function createKit(
  manager: EntityManager,
  spec: KitSpec,
  mascot: Mascot,
  ctx: KitContext,
): Promise<SeededSpotKit> {
  const { userId, files } = ctx;
  const label = mascot.name;
  const ficha = await insertAsset(manager, {
    userId,
    kind: 'kit_reference',
    name: `${label} ficha`,
    fileUrl: files.ficha,
  });
  const masterView = await insertAsset(manager, {
    userId,
    kind: 'kit_candidate',
    name: `${label} vista mestre`,
    fileUrl: files.masterView,
  });
  const canonical = { traits: spec.traits, colors: spec.colors, style: spec.style, doNots: [] };
  const approvedAt = new Date();
  const kits = manager.getRepository(McCharacterKit);
  const kit = await kits.save(
    kits.create({
      userId,
      mascotId: mascot.id,
      style: spec.style,
      identityAssetId: ficha,
      referenceAssetIds: [ficha],
      status: McKitStatus.APPROVED,
      canonicalDesc: JSON.stringify(canonical),
      voiceId: `seed-voice-${spec.art}`,
      approvedAt,
    }),
  );
  const bibles = manager.getRepository(McCharacterBibleVersion);
  const bible = await bibles.save(
    bibles.create({
      userId,
      kitId: kit.id,
      version: 1,
      status: 'approved',
      sheet: {
        canonical,
        wardrobe: [{ en: spec.traits[1] }],
        proportions: null,
        subject: spec.subject,
      },
      voiceId: kit.voiceId,
      masterViewAssetId: masterView,
      approvedAt,
    }),
  );
  return {
    art: spec.art,
    mascotName: mascot.name,
    mascotId: mascot.id,
    kitId: kit.id,
    bibleVersionId: bible.id,
    assetIds: [ficha, masterView],
  };
}

/** O kit que já existe: o mesmo `mascotId` volta com a ficha e a versão aprovada que a primeira execução criou. */
async function existingKit(
  manager: EntityManager,
  spec: KitSpec,
  mascot: Mascot,
  kit: McCharacterKit,
): Promise<SeededSpotKit> {
  const bible = await manager
    .getRepository(McCharacterBibleVersion)
    .findOneByOrFail({ kitId: kit.id, version: 1 });
  return {
    art: spec.art,
    mascotName: mascot.name,
    mascotId: mascot.id,
    kitId: kit.id,
    bibleVersionId: bible.id,
    assetIds: [kit.identityAssetId as string, bible.masterViewAssetId as string],
  };
}

/**
 * Os 3 kits aprovados, cada um com mascote, ficha e vista mestre (PNGs desenhados, sem provedor) e a versão 1 da ficha
 * aprovada. Achados pelo mascote (`userId` + nome) e pelo `mascotId` do kit: repetir devolve os mesmos ids, sem linha nova.
 */
export async function seedSpotComposeKits(
  dataSource: DataSource,
  target: SeedFileTarget,
  userId: string,
  suffix: string,
): Promise<SeededSpotKit[]> {
  const seeded: SeededSpotKit[] = [];
  for (const spec of SPOT_COMPOSE_KIT_SPECS) {
    const png = await seedKitArtPng(spec.art);
    const ctx: KitContext = {
      userId,
      suffix,
      files: {
        ficha: await writeSeedPng(target, `kit-${spec.art}${suffix}-ficha.png`, png),
        masterView: await writeSeedPng(target, `kit-${spec.art}${suffix}-vista-mestre.png`, png),
      },
    };
    seeded.push(
      await dataSource.transaction(async (manager) => {
        const mascot = await findOrCreateMascot(manager, spec, ctx);
        const kit = await manager.getRepository(McCharacterKit).findOneBy({ mascotId: mascot.id });
        return kit
          ? existingKit(manager, spec, mascot, kit)
          : createKit(manager, spec, mascot, ctx);
      }),
    );
  }
  return seeded;
}
