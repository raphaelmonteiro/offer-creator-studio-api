import { randomUUID } from 'crypto';
import { SPOT_COSTS_SQL } from './spot-admin-costs.service';
import { SpotBackgroundLedgerService } from './spot-background-ledger.service';
import { backgroundRow } from './spot-background.testutil';
import type { SpotLedgerService } from './spot-ledger.service';

describe('SpotBackgroundLedgerService.open', () => {
  const setup = () => {
    const ledger = { recordPaidCall: jest.fn(async () => 'call-1') };
    return {
      ledger,
      service: new SpotBackgroundLedgerService(ledger as unknown as SpotLedgerService),
    };
  };

  it('Fora dos custos do spot: a linha leva o id da geração em executionId e o rascunho em meta, sem spotId, versão nem kit', async () => {
    const { ledger, service } = setup();
    const row = backgroundRow({ draftId: randomUUID() });

    const callId = await service.open({
      row,
      provider: 'mock',
      model: 'gpt-image',
      estimatedUsd: 0,
    });

    expect(callId).toBe('call-1');
    expect(ledger.recordPaidCall).toHaveBeenCalledWith({
      userId: row.userId,
      kind: 'image',
      provider: 'openai',
      model: 'gpt-image',
      estimatedUsd: 0,
      meta: { draftId: row.draftId, backgroundId: row.id, provider: 'mock' },
      links: { executionId: row.id },
    });
  });

  it('a conta dos custos do spot só soma linhas ligadas a um spot: a do fundo, sem spotId, fica de fora', () => {
    expect(SPOT_COSTS_SQL).toContain('JOIN mc_spots s ON s.id = c."spotId"');
    expect(SPOT_COSTS_SQL).toContain('c."spotId" IS NOT NULL');
  });
});
