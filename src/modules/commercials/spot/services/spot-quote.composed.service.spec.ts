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
