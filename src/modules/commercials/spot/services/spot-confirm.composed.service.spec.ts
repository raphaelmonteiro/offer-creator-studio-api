import { composedSpotDocument } from '../domain/spot-composed-document.testutil';
import { SpotRuleError } from '../domain/spot-errors';
import { dto, fail, setup } from './spot-confirm.fixture';

/** O spot composto com a janela do personagem em cima de um card: a guarda da janela recusaria, a da silhueta decide. */
function composedOverCard() {
  const document = composedSpotDocument();
  document.region = { x: 0.06, y: 0.12, w: 0.3, h: 0.1 };
  return document;
}

describe('SpotConfirmService: guarda do personagem no spot composto (C-6)', () => {
  it('a janela sobre um card e a silhueta livre: o confirm de produce segue e abre a rodada', async () => {
    const { service, coverage, state } = setup({ version: { document: composedOverCard() } });

    const result = await service.confirm('u1', 's1', dto);

    expect(result.replayed).toBe(false);
    expect(coverage.assertSpotUncovered).toHaveBeenCalledTimes(1);
    expect(state.move).toHaveBeenCalled();
  });

  it('a silhueta sobre o preço depois da cotação: 422 SPOT_REGION_INVALID antes de gastar, sem mover a versão nem escolher motor', async () => {
    const { service, coverage, state, resolver } = setup({
      version: { document: composedOverCard() },
    });
    coverage.assertSpotUncovered.mockRejectedValue(
      new SpotRuleError('SPOT_REGION_INVALID', 'O personagem cobre o preço.', {
        reason: 'CHARACTER_COVERS',
        blocks: [],
      }),
    );

    expect(await fail(service.confirm('u1', 's1', dto))).toEqual({
      status: 422,
      code: 'SPOT_REGION_INVALID',
    });

    expect(state.move).not.toHaveBeenCalled();
    expect(resolver.resolve).not.toHaveBeenCalled();
  });
});
