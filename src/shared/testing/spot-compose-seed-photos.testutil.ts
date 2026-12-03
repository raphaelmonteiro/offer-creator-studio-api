import { DataSource } from 'typeorm';
import { addProductAlias } from '../../modules/gallery/product-alias';
import { insertGalleryPhoto } from './e2e-seed';
import { SeedFileTarget } from './e2e-seed-scenes';

/** As 12 fotos de produto da galeria do "Compor a peça": os nomes do mockup e mais cinco (a cor só distingue o PNG). */
export const SPOT_COMPOSE_PHOTO_NAMES = [
  'Papel Higiênico 12 rolos',
  'Café Torrado 500g',
  'Arroz Tipo 1 5kg',
  'Leite Integral 1L',
  'Macarrão Espaguete 500g',
  'Cupim Bovino',
  'Frango Assado',
  'Feijão Carioca 1kg',
  'Óleo de Soja 900ml',
  'Açúcar Refinado 1kg',
  'Detergente Neutro 500ml',
  'Refrigerante Cola 2L',
] as const;

export interface SeededSpotPhoto {
  id: string;
  name: string;
  filename: string;
  url: string;
}

/** A data fixa do nome escolhido: o `metadata` é o mesmo a cada execução. */
const CHOSEN_AT = '2026-12-01T00:00:00.000Z';

const colorOf = (index: number): [number, number, number] => [
  60 + ((index * 37) % 160),
  90 + ((index * 53) % 140),
  70 + ((index * 71) % 150),
];

/**
 * As 12 fotos na Galeria (PNG liso, linha `gallery_images` pronta, nome escolhido em `metadata.aliases`), achadas pelo
 * nome do arquivo se já existirem. `suffix` entra no nome do arquivo (vazio no comando; único no spec).
 */
export async function seedSpotComposePhotos(
  dataSource: DataSource,
  target: SeedFileTarget,
  suffix: string,
): Promise<SeededSpotPhoto[]> {
  const photos: SeededSpotPhoto[] = [];
  for (const [index, name] of SPOT_COMPOSE_PHOTO_NAMES.entries()) {
    const filename = `spot-compose-foto-${String(index + 1).padStart(2, '0')}${suffix}.png`;
    const metadata = addProductAlias(null, name, CHOSEN_AT)?.metadata;
    const { id, url } = await insertGalleryPhoto(dataSource, target, {
      filename,
      width: 240,
      height: 240,
      color: colorOf(index),
      metadata,
    });
    photos.push({ id, name, filename, url });
  }
  return photos;
}
