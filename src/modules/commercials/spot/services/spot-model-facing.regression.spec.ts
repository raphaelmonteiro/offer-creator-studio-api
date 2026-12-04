import * as fs from 'fs/promises';
import * as path from 'path';
import * as sharp from 'sharp';
import { SpotModelFacingService } from './spot-model-facing.service';
import { facingDocument, makeFacingArt, makeFacingFigure } from './spot-model-facing.testutil';

/**
 * A entrada do motor dos modos atuais, pixel a pixel, contra PNGs gravados da base (change 61, task 1.8): o parâmetro
 * `composedCharacter` não pode mexer em `over_art` nem em `full_frame`. Para gravar de novo (só quando o dono mudar a
 * entrada de propósito): `RECORD_FACING_FIXTURES=1 npx jest spot-model-facing.regression`.
 */
const DIR = path.join(__dirname, '__fixtures__', 'spot-model-facing');

async function expectSamePixels(actual: Buffer, name: string): Promise<void> {
  const file = path.join(DIR, `${name}.png`);
  if (process.env.RECORD_FACING_FIXTURES === '1') {
    await fs.mkdir(DIR, { recursive: true });
    await fs.writeFile(file, actual);
  }
  const expected = await sharp(file).raw().toBuffer({ resolveWithObject: true });
  const got = await sharp(actual).raw().toBuffer({ resolveWithObject: true });
  expect(got.info).toMatchObject({
    width: expected.info.width,
    height: expected.info.height,
    channels: expected.info.channels,
  });
  expect(got.data.equals(expected.data)).toBe(true);
}

describe('SpotModelFacingService sem composedCharacter: a entrada dos modos atuais não muda', () => {
  const service = new SpotModelFacingService();

  it.each([
    ['over-art-as-is', {}, ['1:1', '4:3'], false],
    ['over-art-extended', { region: { x: 0, y: 0, w: 0.5, h: 0.2 } }, ['1:1'], false],
    ['over-art-composite', { contextSource: 'composite' }, ['1:1', '4:3'], true],
    ['full-frame-as-is', { mode: 'full_frame' }, null, false],
    ['full-frame-composite', { mode: 'full_frame', contextSource: 'composite' }, ['9:16'], true],
  ])('%s', async (name, over, aspectRatios, withFigure) => {
    const result = await service.build({
      art: await makeFacingArt(),
      document: facingDocument(over as never),
      aspectRatios,
      ...(withFigure ? { characterCutout: await makeFacingFigure() } : {}),
    });
    await expectSamePixels(result.image, name);
  });
});
