import { TerminalProviderError } from '../../../../shared/providers/provider-errors';
import { composeDescriptorFixture } from '../domain/spot-compose-descriptor.testutil';
import { composedSpotDocument } from '../domain/spot-composed-document.testutil';
import type { SpotDocument } from '../domain/spot-document';
import { SpotAssemblyService } from './spot-assembly.service';
import { compiledFixture, spotDocFixture } from './spot-ops.fixture';
import type { SpotRenderRequest } from './spot-renderer';

const STOP = new Error('render interrompido pelo teste');

const FILES: Record<string, string> = {
  back: '/uploads/back.png',
  front: '/uploads/front.png',
  flat: '/uploads/flat.png',
  clip: '/uploads/clip.webm',
  audio: '/uploads/audio.mp3',
  art: '/uploads/art.png',
};

function setup(missing: string[] = []) {
  const dataSource = {
    getRepository: () => ({
      findOneBy: async ({ id }: { id: string }) =>
        missing.includes(id) || !FILES[id] ? null : { id, fileUrl: FILES[id] },
    }),
  };
  const renderer = {
    render: jest.fn(async (_request: SpotRenderRequest) => {
      throw STOP;
    }),
  };
  const storage = { absoluteFromUrl: (url: string) => `/abs${url}` };
  const ffmpeg = { createTempDir: async () => '/tmp/assembly', removeTempDir: jest.fn() };
  const service = new SpotAssemblyService(
    dataSource as never,
    renderer as never,
    {} as never,
    storage as never,
    ffmpeg as never,
  );
  const assemble = (document: SpotDocument, engineAspectRatios?: string[] | null) =>
    service.assemble({
      userId: 'u1',
      spotId: 's1',
      versionId: 'v1',
      versionNumber: 1,
      document,
      compiled: { ...compiledFixture(4000), audioAssetId: 'audio' },
      clipAssetId: 'clip',
      engineAspectRatios,
    });
  return { assemble, renderer };
}

const composedWith = (foregroundAssetId: string | null): SpotDocument =>
  composedSpotDocument(composeDescriptorFixture(), {
    art: { backAssetId: 'back', foregroundAssetId, flatAssetId: 'flat', flatHash: 'f'.repeat(64) },
  });

describe('SpotAssemblyService no spot composto: os planos e a arte achatada (62, 1.9)', () => {
  it('com plano da frente: a arte é o plano de trás, o plano da frente e a arte achatada vão nas props, e o mock recebe o quarto arquivo', async () => {
    const { assemble, renderer } = setup();

    await expect(assemble(composedWith('front'))).rejects.toBe(STOP);

    const { props, files } = renderer.render.mock.calls[0][0];
    expect(props.artSrc.endsWith('/uploads/back.png')).toBe(true);
    expect(props.foreground.src.endsWith('/uploads/front.png')).toBe(true);
    expect(props.highlightSrc.endsWith('/uploads/flat.png')).toBe(true);
    expect(props.clip).toMatchObject({ alpha: true, box: expect.any(Object) });
    expect(files).toEqual({
      art: '/abs/uploads/back.png',
      clip: '/abs/uploads/clip.webm',
      audio: '/abs/uploads/audio.mp3',
      foreground: '/abs/uploads/front.png',
    });
  });

  it('a lista de razões do motor da tomada chega à caixa do personagem: sem ela a razão é exata, com a lista é a da janela (task 1.22)', async () => {
    const { assemble, renderer } = setup();
    const document = composedWith('front');

    await expect(assemble(document, null)).rejects.toBe(STOP);
    await expect(assemble(document, ['1:1', '16:9'])).rejects.toBe(STOP);

    // O retângulo da semente tem proporção 0,531: sem lista a razão é 1,5 vez ela (0,797); com a lista é a de 1:1.
    const [exact, listed] = renderer.render.mock.calls.map((call) => call[0].props.clip.box);
    expect(exact.w / exact.h).toBeCloseTo(0.797, 2);
    expect(listed.w / listed.h).toBeCloseTo(1, 2);
  });

  it('sem plano da frente: foreground é null nas props e o mock não recebe quarto arquivo', async () => {
    const { assemble, renderer } = setup();

    await expect(assemble(composedWith(null))).rejects.toBe(STOP);

    const { props, files } = renderer.render.mock.calls[0][0];
    expect(props.foreground).toBeNull();
    expect(props.highlightSrc.endsWith('/uploads/flat.png')).toBe(true);
    expect(Object.keys(files)).toEqual(['art', 'clip', 'audio']);
  });

  it.each([
    ['o plano da frente', 'front'],
    ['a arte achatada', 'flat'],
    ['o plano de trás', 'back'],
  ])('sem %s no armazenamento: missing_input_asset e nenhum render', async (_name, id) => {
    const { assemble, renderer } = setup([id]);

    const error = await assemble(composedWith('front')).catch((e) => e);

    expect(error).toBeInstanceOf(TerminalProviderError);
    expect(error.code).toBe('missing_input_asset');
    expect(renderer.render).not.toHaveBeenCalled();
  });

  it('modos atuais: as props de hoje (sem highlightSrc, foreground nem alpha) e só três arquivos', async () => {
    const { assemble, renderer } = setup();
    const document = spotDocFixture() as unknown as SpotDocument;
    document.art.assetId = 'art';

    await expect(assemble(document)).rejects.toBe(STOP);

    const { props, files } = renderer.render.mock.calls[0][0];
    expect(props).not.toHaveProperty('highlightSrc');
    expect(props).not.toHaveProperty('foreground');
    expect(props.clip).not.toHaveProperty('alpha');
    expect(Object.keys(files)).toEqual(['art', 'clip', 'audio']);
  });
});
