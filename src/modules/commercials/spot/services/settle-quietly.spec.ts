import { Logger } from '@nestjs/common';
import type { SpotLedgerService } from './spot-ledger.service';
import { settleQuietly } from './settle-quietly';

describe('settleQuietly', () => {
  afterEach(() => jest.restoreAllMocks());

  it('fecha a linha com o que recebeu', async () => {
    const ledger = { settlePaidCall: jest.fn(async () => undefined) };

    await settleQuietly(ledger as unknown as SpotLedgerService, 'call-1', { result: 'ok' });

    expect(ledger.settlePaidCall).toHaveBeenCalledWith('call-1', { result: 'ok' });
  });

  it('a falha ao fechar não derruba quem chama: vai para o log com o id da linha', async () => {
    const error = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const ledger = {
      settlePaidCall: jest.fn(async () => {
        throw new Error('banco fora');
      }),
    };

    await expect(
      settleQuietly(ledger as unknown as SpotLedgerService, 'call-2', { result: 'failed' }),
    ).resolves.toBeUndefined();

    expect(error).toHaveBeenCalledWith('Ledger: linha call-2 não fechada (banco fora)');
  });
});
