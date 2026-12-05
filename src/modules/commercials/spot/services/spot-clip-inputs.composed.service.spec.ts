import * as sharp from 'sharp';
import { composeBlock, composeDescriptorFixture } from '../domain/spot-compose-descriptor.testutil';
import { composedSpotDocument } from '../domain/spot-composed-document.testutil';
import type { SpotDocument } from '../domain/spot-document';
import { compiledFixture, spotDocFixture } from './spot-ops.fixture';
import { SpotClipInputsService } from './spot-clip-inputs.service';
import { roundMetaOf } from './spot-clip-round-meta';

const CUTOUT = Buffer.from('corpo-com-alfa');
const ENGINE = { aspectRatios: ['9:16'] };

async function setup() {
  const image = await sharp({
    create: { width: 90, height: 160, channels: 3, background: '#00B140' },
  })
    .png()
    .toBuffer();
  const dataSource = {
    getRepository: () => ({
      findOneBy: async ({ id }: { id: string }) => ({ fileUrl: `/u/${id}` }),
    }),
  };
  const storage = { readUploadsFile: jest.fn(async () => Buffer.from('arquivo')) };
  const modelFacing = {
    build: jest.fn(async (_input: Record<string, unknown>) => ({
      image,
      width: 90,
      height: 160,
      aspectRatio: '9:16',
      maskedBoxes: [],
      keyColor: '#00B140' as const,
    })),
  };
  const cutout = { build: jest.fn(async () => CUTOUT) };
  const service = new SpotClipInputsService(
    dataSource as never,
    storage as never,
    modelFacing as never,
    { assertNoLegibleText: jest.fn() } as never,
    cutout as never,
  );
  const build = (document: SpotDocument) =>
    service.build({
      userId: 'u1',
      spotId: 's1',
      versionId: 'v1',
      document,
      compiled: compiledFixture(18_181),
      engine: ENGINE as never,
    });
  return { build, modelFacing, cutout, image };
}

describe('SpotClipInputsService no spot composto: o personagem até o motor (62, 1.9)', () => {
  it('manda o composedCharacter (enquadramento, corte e proporção) com o corpo da vista mestre, e guarda a cor-chave', async () => {
    const { build, modelFacing, cutout } = await setup();
    const descriptor = composeDescriptorFixture();
    const block = composeBlock(descriptor, 'character');
    block.framing = 'half_body';
    block.cut = { ratio: 0.6, touches: { kind: 'piece_edge', edge: 'bottom' } };
    const document = composedSpotDocument(descriptor);

    const round = await build(document);

    expect(cutout.build).toHaveBeenCalledWith(document.character.masterViewAssetId);
    expect(modelFacing.build.mock.calls[0][0]).toMatchObject({
      aspectRatios: ['9:16'],
      characterCutout: CUTOUT,
      composedCharacter: {
        framing: 'half_body',
        cutRatio: 0.6,
        targetAspect: (0.17 * 1080) / (0.18 * 1920),
      },
    });
    expect(round.keyColor).toBe('#00B140');
    expect(roundMetaOf(round)).toMatchObject({ keyColor: '#00B140', aspectRatio: '9:16' });
  });

  it('modos atuais: nenhum composedCharacter na chamada e nenhum keyColor na entrada guardada', async () => {
    const { build, modelFacing } = await setup();
    modelFacing.build.mockResolvedValueOnce({
      image: Buffer.from(
        await sharp({ create: { width: 8, height: 8, channels: 3, background: '#808080' } })
          .png()
          .toBuffer(),
      ),
      width: 8,
      height: 8,
      aspectRatio: '1:1',
      maskedBoxes: [],
    } as never);

    const round = await build(spotDocFixture() as unknown as SpotDocument);

    expect(modelFacing.build.mock.calls[0][0]).not.toHaveProperty('composedCharacter');
    expect(round).not.toHaveProperty('keyColor');
    expect(roundMetaOf(round)).not.toHaveProperty('keyColor');
  });
});
