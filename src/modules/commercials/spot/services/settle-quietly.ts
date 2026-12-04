import { Logger } from '@nestjs/common';
import type { SettleInput } from '../domain/spot-ledger-rules';
import type { SpotLedgerService } from './spot-ledger.service';

const logger = new Logger('SettleQuietly');

/**
 * Fecha a linha do ledger sem derrubar a geração já paga: a falha de fechar só vai para o log. Serve ao ledger da
 * imagem do personagem do kit e ao do fundo do `Compor a peça` (change 58), que fecham as linhas do mesmo `SpotLedgerService`.
 */
export async function settleQuietly(
  ledger: SpotLedgerService,
  callId: string,
  settle: SettleInput,
): Promise<void> {
  try {
    await ledger.settlePaidCall(callId, settle);
  } catch (err) {
    logger.error(`Ledger: linha ${callId} não fechada (${(err as Error).message})`);
  }
}
