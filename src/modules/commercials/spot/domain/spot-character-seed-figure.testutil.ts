import * as sharp from 'sharp';
import {
  SeedKitArt,
  seedKitArtPng,
} from '../../../../shared/testing/spot-compose-seed-kit-art.testutil';
import { assertBorder, keyBackground, readRaw } from '../../services/mc-body-tile-image';
import { figureBounds } from '../services/spot-character-cutout.service';
import { type AlphaMask, alphaMaskOf } from './spot-character-mask';

/** A figura de um kit da semente depois do recorte de hoje (fundo chaveado, rente à silhueta); recusa o fundo não liso. */
export async function seedFigureMask(kind: SeedKitArt): Promise<AlphaMask> {
  const raw = await readRaw(await seedKitArtPng(kind));
  keyBackground(raw, await assertBorder(raw));
  const bounds = figureBounds(raw);
  const cropped = await sharp(raw.data, {
    raw: { width: raw.width, height: raw.height, channels: 4 },
  })
    .extract(bounds)
    .raw()
    .toBuffer({ resolveWithObject: true });
  return alphaMaskOf({
    data: cropped.data,
    width: cropped.info.width,
    height: cropped.info.height,
  });
}
