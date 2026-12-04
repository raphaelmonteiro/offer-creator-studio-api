import { DataSource } from 'typeorm';
import { User } from '../../modules/auth/entities/user.entity';
import { seedUser } from './e2e-seed';
import { E2E_CDN_URL, FIXED_IDENTITY, SeedIdentity } from './e2e-seed-identity';
import { SeedFileTarget } from './e2e-seed-scenes';
import { cleanupSpotComposeSeed } from './spot-compose-seed-cleanup.testutil';
import { SeededSpotClient, seedSpotComposeClients } from './spot-compose-seed-clients.testutil';
import { SeededSpotKit, seedSpotComposeKits } from './spot-compose-seed-kits.testutil';
import { SeededSpotPhoto, seedSpotComposePhotos } from './spot-compose-seed-photos.testutil';

/** Os ids que a limpeza apaga (e só eles). */
export interface SpotComposeSeedIds {
  bibleVersionIds: string[];
  kitIds: string[];
  assetIds: string[];
  mascotIds: string[];
  photoIds: string[];
  clientIds: string[];
  /** As lojas dos clientes (a limpeza por id as alcança pelo `ON DELETE CASCADE` dos clientes). */
  storeIds: string[];
  /** O usuário que esta semente criou para si (com `suffix`); vazio quando é o `e2e@chroma.local` compartilhado. */
  ownUserId: string | null;
  /** Arquivos fora de `spot-compose-seed/`, relativos a `uploadsDir` (as fotos da galeria). */
  filenames: string[];
}

export interface SpotComposeSeed {
  user: User;
  kits: SeededSpotKit[];
  photos: SeededSpotPhoto[];
  clients: SeededSpotClient[];
  /** Os ids de tudo que a semente criou, para quem for limpar por id (L-33). */
  ids: SpotComposeSeedIds;
  /** Apaga só o que esta semente devolveu, por id, com os arquivos. */
  cleanup(): Promise<void>;
}

export interface SpotComposeSeedOptions extends Partial<SeedFileTarget> {
  uploadsDir: string;
  /**
   * Vazio (o comando `npm run e2e:seed:spot-compose`): os nomes, CNPJs e arquivos fixos e o usuário `e2e@chroma.local`.
   * Preenchido (o spec): tudo ganha o sufixo e o usuário é próprio, para o spec limpar sem tocar o resto.
   */
  suffix?: string;
}

function identityOf(suffix: string): SeedIdentity {
  return suffix ? { ...FIXED_IDENTITY, email: `e2e-spot-${suffix}@example.com` } : FIXED_IDENTITY;
}

/**
 * A semente do modo "Compor a peça" (change 56, task 1.13): 3 kits aprovados (fundo liso, fundo não liso e cabeção 3D),
 * 12 fotos de produto na galeria e 3 clientes (Mercado Bom Preço, com o logo em #166534 e #D7261E, endereço e fixo; um sem logo, com a loja "Loja Centro"; e um com logo quadrado).
 * Sem provedor: os PNGs são desenhados no código. Idempotente: repetir devolve os mesmos ids, sem linha nova.
 * Chamar depois de `openE2eDb` (o banco já montado, só banco `_e2e`).
 */
export async function applySpotComposeSeed(
  dataSource: DataSource,
  options: SpotComposeSeedOptions,
): Promise<SpotComposeSeed> {
  const suffix = options.suffix ?? '';
  const target: SeedFileTarget = {
    uploadsDir: options.uploadsDir,
    cdnUrl: options.cdnUrl ?? E2E_CDN_URL,
  };
  const user = await seedUser(dataSource, identityOf(suffix));
  const kits = await seedSpotComposeKits(dataSource, target, user.id, suffix);
  const photos = await seedSpotComposePhotos(dataSource, target, suffix);
  const clients = await seedSpotComposeClients(dataSource, target, suffix);
  const ids: SpotComposeSeedIds = {
    bibleVersionIds: kits.map((kit) => kit.bibleVersionId),
    kitIds: kits.map((kit) => kit.kitId),
    assetIds: kits.flatMap((kit) => kit.assetIds),
    mascotIds: kits.map((kit) => kit.mascotId),
    photoIds: photos.map((photo) => photo.id),
    clientIds: clients.map((client) => client.id),
    storeIds: clients.flatMap((client) => client.storeIds),
    ownUserId: suffix ? user.id : null,
    filenames: photos.map((photo) => `gallery/${photo.filename}`),
  };
  return {
    user,
    kits,
    photos,
    clients,
    ids,
    cleanup: () => cleanupSpotComposeSeed(dataSource, target, ids),
  };
}
