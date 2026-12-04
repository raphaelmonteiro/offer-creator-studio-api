import { composeBlock, composeDescriptorFixture } from '../domain/spot-compose-descriptor.testutil';
import { composedSpotDocument } from '../domain/spot-composed-document.testutil';
import type { SpotDocument } from '../domain/spot-document';
import { spotDocFixture } from './spot-ops.fixture';
import { sentReferenceOf } from './spot-sent-reference';

const CUTOUT = Buffer.from('corpo-com-alfa');
const IMAGE = Buffer.from('entrada-do-motor');

function deps() {
  const modelFacing = { build: jest.fn(async () => ({ image: IMAGE, width: 540, height: 960 })) };
  const cutout = { build: jest.fn(async () => CUTOUT) };
  return { modelFacing, cutout, as: { modelFacing, cutout } as never };
}

const art = Buffer.from('arte');
const ratios = ['9:16'];

describe('sentReferenceOf: o que o motor viu, refeito para o alinhamento do ingest (62, 1.9)', () => {
  it('spot composto: a entrada é a figura (composedCharacter) com o corpo da vista mestre, como na rodada', async () => {
    const d = deps();
    const descriptor = composeDescriptorFixture();
    const character = composeBlock(descriptor, 'character');
    character.framing = 'bust';
    character.cut = { ratio: 0.55, touches: { kind: 'piece_edge', edge: 'bottom' } };
    const document = composedSpotDocument(descriptor);

    const reference = await sentReferenceOf(d.as, { art, document, aspectRatios: ratios });

    expect(reference).toEqual({ width: 540, height: 960, png: IMAGE });
    expect(d.cutout.build).toHaveBeenCalledWith(document.character.masterViewAssetId);
    expect(d.modelFacing.build).toHaveBeenCalledWith({
      art,
      document,
      aspectRatios: ratios,
      characterCutout: CUTOUT,
      composedCharacter: expect.objectContaining({ framing: 'bust', cutRatio: 0.55 }),
    });
  });

  it('modos atuais: a mesma chamada de hoje, sem composedCharacter e sem buscar o corpo', async () => {
    const d = deps();
    const document = spotDocFixture() as unknown as SpotDocument;

    await sentReferenceOf(d.as, { art, document, aspectRatios: ratios });

    expect(d.cutout.build).not.toHaveBeenCalled();
    expect(d.modelFacing.build).toHaveBeenCalledWith({ art, document, aspectRatios: ratios });
  });

  it('o corpo da vista mestre que falha sobe (o ingest segue sem referência, como hoje)', async () => {
    const d = deps();
    d.cutout.build.mockRejectedValue(new Error('vista mestre sem corpo'));

    await expect(
      sentReferenceOf(d.as, { art, document: composedSpotDocument(), aspectRatios: ratios }),
    ).rejects.toThrow('vista mestre sem corpo');
  });
});
