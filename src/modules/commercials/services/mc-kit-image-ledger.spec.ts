import { TerminalProviderError } from '../../../shared/providers/provider-errors';
import { SpotLedgerService } from '../spot/services/spot-ledger.service';
import { failureSettle, trackKitImageCall } from './mc-kit-image-ledger';

const kit = { id: 'k1', userId: 'u1' };
const fakeLedger = () => {
  const ledger = {
    recordPaidCall: jest.fn().mockResolvedValue('call-1'),
    settlePaidCall: jest.fn().mockResolvedValue(true),
  };
  return { ledger, svc: ledger as unknown as SpotLedgerService };
};
const image = {
  image: Buffer.from('x'),
  model: 'openai/gpt-image-2.5/flare/edit',
  billableUnits: 0.0448,
  requestId: 'req-9',
  callUsage: { inputTokens: 0, outputTokens: 0, images: 1 },
};

describe('trackKitImageCall (ledger das imagens do kit e da Bíblia)', () => {
  it('abre a linha pending ANTES de gerar (estimativa da tarifa) e fecha a mesma linha com unidades do fal', async () => {
    const { ledger, svc } = fakeLedger();
    const run = jest.fn().mockImplementation(async () => {
      expect(ledger.recordPaidCall).toHaveBeenCalledTimes(1);
      expect(ledger.settlePaidCall).not.toHaveBeenCalled();
      return image;
    });
    const out = await trackKitImageCall(
      svc,
      {
        kit,
        bibleVersionId: 'bv1',
        vendor: 'fal',
        model: 'openai/gpt-image-2.5/flare/edit',
        call: 'master_view',
      },
      run,
    );
    expect(out).toBe(image);
    expect(ledger.recordPaidCall).toHaveBeenCalledWith({
      userId: 'u1',
      kind: 'image',
      provider: 'fal',
      model: 'openai/gpt-image-2.5/flare/edit',
      estimatedUsd: 0.0527,
      meta: { call: 'master_view' },
      links: { kitId: 'k1', bibleVersionId: 'bv1' },
    });
    expect(ledger.settlePaidCall).toHaveBeenCalledWith(
      'call-1',
      expect.objectContaining({
        result: 'ok',
        costSource: 'estimated_rate',
        billableUnits: 0.0448,
        providerRequestId: 'req-9',
        actualUsd: 0.0527,
      }),
    );
  });

  it('saldo/chave = refused (sem cobrança); timeout = timed_out; resto = failed; o erro segue', async () => {
    const cases: Array<[string, string]> = [
      ['quota', 'refused'],
      ['provider_auth', 'refused'],
      ['provider_timeout', 'timed_out'],
      ['content_policy', 'failed'],
    ];
    for (const [code, result] of cases) {
      const { ledger, svc } = fakeLedger();
      const err = new TerminalProviderError('x', code);
      await expect(
        trackKitImageCall(svc, { kit, vendor: 'fal', model: 'm', call: 'reference' }, () =>
          Promise.reject(err),
        ),
      ).rejects.toBe(err);
      expect(ledger.settlePaidCall).toHaveBeenCalledWith('call-1', { result, failureCode: code });
    }
    expect(failureSettle(new Error('rede')).result).toBe('failed');
  });

  it('falha ao fechar a linha não derruba a imagem já paga; falha ao abrir propaga (nada gasto sem registro)', async () => {
    const a = fakeLedger();
    a.ledger.settlePaidCall.mockRejectedValue(new Error('db'));
    await expect(
      trackKitImageCall(
        a.svc,
        { kit, vendor: 'fal', model: 'm', call: 'candidate' },
        async () => image,
      ),
    ).resolves.toBe(image);
    const b = fakeLedger();
    b.ledger.recordPaidCall.mockRejectedValue(new Error('db'));
    const run = jest.fn();
    await expect(
      trackKitImageCall(b.svc, { kit, vendor: 'fal', model: 'm', call: 'candidate' }, run),
    ).rejects.toThrow('db');
    expect(run).not.toHaveBeenCalled();
  });

  it('R11: se a linha do ledger não abre, nenhuma chamada paga sai (não existe caminho sem registro)', async () => {
    const { ledger, svc } = fakeLedger();
    ledger.recordPaidCall.mockRejectedValue(new Error('db fora'));
    const run = jest.fn().mockResolvedValue(image);
    await expect(
      trackKitImageCall(svc, { kit, vendor: 'gemini', model: 'm', call: 'candidate' }, run),
    ).rejects.toThrow('db fora');
    expect(run).not.toHaveBeenCalled();
  });
});
