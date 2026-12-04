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

describe('SpotConfirmService: update_offer do spot composto vai para o serviço da arte recapturada (D-19)', () => {
  const finalized = { status: 'finalized', rounds: 1 };

  it('spot composto: o serviço do composto cuida; o de fala, o de região e o catálogo não são chamados', async () => {
    const { service, composedOffer, speech, regions } = setup({
      quote: { operation: 'update_offer' },
      version: { ...finalized, document: composedSpotDocument() },
    });

    const result = await service.confirm('u1', 's1', dto);

    expect(result.replayed).toBe(false);
    expect(composedOffer.confirm).toHaveBeenCalledTimes(1);
    expect(speech.confirm).not.toHaveBeenCalled();
    expect(regions.setRegion).not.toHaveBeenCalled();
  });

  it('spot de hoje: segue pelo serviço de fala, sem o do composto', async () => {
    const { service, composedOffer, speech } = setup({
      quote: { operation: 'update_offer' },
      version: finalized,
    });

    await service.confirm('u1', 's1', dto);

    expect(speech.confirm).toHaveBeenCalledTimes(1);
    expect(composedOffer.confirm).not.toHaveBeenCalled();
  });

  it('edit_script no spot composto segue pelo serviço de fala (só o update_offer muda de caminho)', async () => {
    const { service, composedOffer, speech } = setup({
      quote: { operation: 'edit_script' },
      version: { ...finalized, document: composedSpotDocument() },
    });

    await service.confirm('u1', 's1', dto);

    expect(speech.confirm).toHaveBeenCalledTimes(1);
    expect(composedOffer.confirm).not.toHaveBeenCalled();
  });

  it('perdeu a corrida do CAS da cotação: devolve o replay', async () => {
    const { service, composedOffer } = setup({
      quote: { operation: 'update_offer' },
      version: { ...finalized, document: composedSpotDocument() },
    });
    composedOffer.confirm.mockResolvedValueOnce(false);

    await expect(service.confirm('u1', 's1', dto)).resolves.toMatchObject({ replayed: true });
  });

  it('recusa do serviço do composto (arte já usada) sai como 422 do mesmo jeito que as outras regras', async () => {
    const { service, composedOffer } = setup({
      quote: { operation: 'update_offer' },
      version: { ...finalized, document: composedSpotDocument() },
    });
    composedOffer.confirm.mockRejectedValueOnce(
      new SpotRuleError('SPOT_COMPOSED_ART_USED', 'Esta arte já foi usada. Mude o preço de novo.'),
    );

    expect(await fail(service.confirm('u1', 's1', dto))).toEqual({
      status: 422,
      code: 'SPOT_COMPOSED_ART_USED',
    });
  });
});
