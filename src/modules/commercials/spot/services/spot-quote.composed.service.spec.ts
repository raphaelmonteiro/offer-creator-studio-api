import { composedSpotDocument } from '../domain/spot-composed-document.testutil';
import { SpotRuleError } from '../domain/spot-errors';
import { compiledFixture } from './spot-ops.fixture';
import { setup } from './spot-quote.fixture';

/** O spot composto com a janela do personagem em cima de um card: a guarda da janela recusaria, a da silhueta decide. */
function composedOverCard() {
  const document = composedSpotDocument();
  document.region = { x: 0.06, y: 0.12, w: 0.3, h: 0.1 };
  return document;
}

const composedVersion = () => ({ document: composedOverCard(), compiled: compiledFixture(18_181) });

describe('SpotQuoteService: guarda do personagem no spot composto (C-6)', () => {
  it('a janela sobre um card e a silhueta livre: a cotação de produce passa e é gravada', async () => {
    const { service, coverage, saved } = setup(composedVersion());
    const version = composedVersion();

    const view = await service.quote('u1', 's1', { operation: 'produce' });

    expect(view).toMatchObject({ operation: 'produce', credits: 19 });
    expect(coverage.assertSpotUncovered).toHaveBeenCalledTimes(1);
    expect(coverage.assertSpotUncovered).toHaveBeenCalledWith(
      'u1',
      expect.objectContaining({
        art: expect.objectContaining({ kind: 'composed' }),
      }),
    );
    expect(saved).toHaveLength(1);
    expect(version.document.art.kind).toBe('composed');
  });

  it('a silhueta sobre o preço: 422 SPOT_REGION_INVALID, e nenhuma cotação é gravada', async () => {
    const { service, coverage, saved } = setup(composedVersion());
    coverage.assertSpotUncovered.mockRejectedValue(
      new SpotRuleError('SPOT_REGION_INVALID', 'O personagem cobre o preço.', {
        reason: 'CHARACTER_COVERS',
        blocks: [],
      }),
    );

    await expect(service.quote('u1', 's1', { operation: 'produce' })).rejects.toMatchObject({
      status: 422,
      response: expect.objectContaining({ code: 'SPOT_REGION_INVALID' }),
    });

    expect(saved).toEqual([]);
  });
});

describe('SpotQuoteService: operações no spot composto (D-18)', () => {
  const code = (call: Promise<unknown>) =>
    call.then(
      () => null,
      (err) => ({ status: err.status, code: err.response?.code, message: err.response?.message }),
    );
  const finalizedVersion = () => ({ ...composedVersion(), status: 'finalized', rounds: 1 });
  const OFFER = '44444444-4444-4444-8444-444444444444';

  it('set_region: 422 SPOT_COMPOSED_OPERATION_UNAVAILABLE com "o personagem fica onde você o pôs", nada cotado e sem conferir a silhueta', async () => {
    const { service, saved, coverage } = setup(finalizedVersion());

    expect(
      await code(
        service.quote('u1', 's1', {
          operation: 'set_region',
          params: { region: { x: 0.5, y: 0.5, w: 0.3, h: 0.3 } },
        }),
      ),
    ).toEqual({
      status: 422,
      code: 'SPOT_COMPOSED_OPERATION_UNAVAILABLE',
      message: 'Na peça composta, o personagem fica onde você o pôs na peça e não muda aqui.',
    });
    expect(saved).toEqual([]);
    expect(coverage.assertSpotUncovered).not.toHaveBeenCalled();
  });

  it.each([undefined, null])(
    'update_offer com composedArtUploadId %p: 422 SPOT_COMPOSED_ART_REQUIRED, sem ler o catálogo e sem cotar',
    async (upload) => {
      const { service, saved, products } = setup(finalizedVersion());

      expect(
        await code(
          service.quote('u1', 's1', {
            operation: 'update_offer',
            params: { offerBeatId: OFFER, price: '19,90', composedArtUploadId: upload },
          }),
        ),
      ).toEqual({
        status: 422,
        code: 'SPOT_COMPOSED_ART_REQUIRED',
        message:
          'Na peça composta, o preço muda pelo "O preço mudou" desta tela, que refaz a arte.',
      });
      expect(products.findOne).not.toHaveBeenCalled();
      expect(saved).toEqual([]);
    },
  );

  it('edit_script no spot composto: cotado como hoje (fala nova), com a silhueta conferida', async () => {
    const { service, saved, coverage } = setup(finalizedVersion());

    const view = await service.quote('u1', 's1', {
      operation: 'edit_script',
      params: { opening: 'Olha as ofertas da semana!' },
    });

    expect(view).toMatchObject({ operation: 'edit_script' });
    expect(saved).toHaveLength(1);
    expect(coverage.assertSpotUncovered).toHaveBeenCalledTimes(1);
  });
});
