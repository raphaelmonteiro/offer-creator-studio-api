import { SpotRuleError } from '../domain/spot-errors';
import { centered, maskOfSpans } from '../domain/spot-character-mask.testutil';
import {
  characterContext,
  descriptorWithCharacter,
  readyCutout,
} from '../domain/spot-character-rules.testutil';
import { composeBlock } from '../domain/spot-compose-descriptor.testutil';
import type { SpotComposeDescriptor } from '../domain/spot-compose-descriptor';
import { composedSpotDocument } from '../domain/spot-composed-document.testutil';
import { SpotCharacterCoverageService } from './spot-character-coverage.service';
import type { SpotComposeCharacterContextLoader } from './spot-compose-character-context.loader';

const SQUARE = maskOfSpans(100, centered(100, 100, 100));

/** O personagem inteiro sobre a peça toda: cobre o logo do cabeçalho (o topo do descritor de teste está visível). */
function coveringDescriptor(): SpotComposeDescriptor {
  return descriptorWithCharacter('full', { x: 0, y: 0, w: 1, h: 1 });
}

describe('SpotCharacterCoverageService', () => {
  const load = jest.fn();
  const service = new SpotCharacterCoverageService({
    load,
  } as unknown as SpotComposeCharacterContextLoader);

  beforeEach(() => load.mockReset());

  it('carrega o contexto do usuário e do descritor pelo carregador das regras e lança a cobertura', async () => {
    const descriptor = coveringDescriptor();
    load.mockResolvedValue({ character: characterContext(readyCutout(SQUARE)) });
    const failure = await service
      .assertUncovered('user-1', descriptor)
      .catch((err: unknown) => err);
    expect(load).toHaveBeenCalledWith({ userId: 'user-1', document: descriptor });
    expect(failure).toBeInstanceOf(SpotRuleError);
    expect((failure as SpotRuleError).code).toBe('SPOT_REGION_INVALID');
  });

  it('recorte em falha lança SPOT_CHARACTER_CUTOUT_FAILED', async () => {
    load.mockResolvedValue({ character: characterContext({ ok: false, reason: 'NO_FIGURE' }) });
    await expect(service.assertUncovered('user-1', coveringDescriptor())).rejects.toMatchObject({
      code: 'SPOT_CHARACTER_CUTOUT_FAILED',
      details: { reason: 'NO_FIGURE' },
    });
  });

  it('contexto nulo (kit apagado ou de outro usuário) e personagem escondido não lançam', async () => {
    load.mockResolvedValue({ character: null });
    await expect(service.assertUncovered('user-1', coveringDescriptor())).resolves.toBeUndefined();
    const hidden = coveringDescriptor();
    composeBlock(hidden, 'character').visible = false;
    load.mockResolvedValue({ character: characterContext(readyCutout(SQUARE)) });
    await expect(service.assertUncovered('user-1', hidden)).resolves.toBeUndefined();
  });

  it('a peça livre passa', async () => {
    const free = descriptorWithCharacter('full', { x: 0.01, y: 0.99, w: 0.02, h: 0.02 });
    load.mockResolvedValue({ character: characterContext(readyCutout(SQUARE)) });
    await expect(service.assertUncovered('user-1', free)).resolves.toBeUndefined();
  });

  describe('assertSpotUncovered: o spot inteiro', () => {
    const documentOf = (descriptor: SpotComposeDescriptor) => composedSpotDocument(descriptor);

    it('spot composto: confere o descritor congelado em art.composed, e a silhueta sobre o preço é 422 SPOT_REGION_INVALID', async () => {
      const descriptor = coveringDescriptor();
      load.mockResolvedValue({ character: characterContext(readyCutout(SQUARE)) });

      await expect(
        service.assertSpotUncovered('user-1', documentOf(descriptor)),
      ).rejects.toMatchObject({ code: 'SPOT_REGION_INVALID' });

      expect(load).toHaveBeenCalledWith({ userId: 'user-1', document: descriptor });
    });

    it('spot composto com a peça livre passa', async () => {
      const free = descriptorWithCharacter('full', { x: 0.01, y: 0.99, w: 0.02, h: 0.02 });
      load.mockResolvedValue({ character: characterContext(readyCutout(SQUARE)) });

      await expect(
        service.assertSpotUncovered('user-1', documentOf(free)),
      ).resolves.toBeUndefined();
    });

    it.each(['upload', 'chroma', 'generated'] as const)(
      'arte %s: não faz nada, nem carrega o recorte (a guarda desses modos é a da janela)',
      async (kind) => {
        const document = documentOf(coveringDescriptor());
        document.art.kind = kind;

        await expect(service.assertSpotUncovered('user-1', document)).resolves.toBeUndefined();

        expect(load).not.toHaveBeenCalled();
      },
    );
  });
});
