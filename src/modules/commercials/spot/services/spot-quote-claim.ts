import { EntityManager } from 'typeorm';
import { McSpotQuote } from '../entities/mc-spot-quote.entity';

/**
 * Consome a cotação UMA vez (CAS em `confirmedAt`): `false` = outra confirmação da mesma cotação
 * venceu a corrida e quem chama devolve o replay, sem cobrar nem criar nada.
 */
export async function claimQuote(
  manager: EntityManager,
  quoteId: string,
  resultVersionId: string,
): Promise<boolean> {
  const claimed = await manager
    .createQueryBuilder()
    .update(McSpotQuote)
    .set({ confirmedAt: new Date(), resultVersionId })
    .where('id = :id AND "confirmedAt" IS NULL', { id: quoteId })
    .execute();
  return (claimed.affected ?? 0) === 1;
}
