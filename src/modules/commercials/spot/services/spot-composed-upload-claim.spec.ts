import { OFFER_UPLOAD_ID, OFFER_USER_ID } from './spot-composed-offer.testutil';
import { claimComposedUpload } from './spot-composed-upload-claim';

/** O `UpdateQueryBuilder` simulado: guarda o que `set`, `where` e `setParameter` receberam. */
function claimBuilder(affected: number | undefined) {
  const seen: { set?: { metadata: () => string }; where?: [string, Record<string, unknown>] } & {
    parameters: Record<string, unknown>;
  } = { parameters: {} };
  const qb: Record<string, unknown> = {};
  qb.update = () => qb;
  qb.set = (values: { metadata: () => string }) => ((seen.set = values), qb);
  qb.where = (sql: string, params: Record<string, unknown>) => ((seen.where = [sql, params]), qb);
  qb.setParameter = (key: string, value: unknown) => ((seen.parameters[key] = value), qb);
  qb.execute = async () => ({ affected });
  return { manager: { createQueryBuilder: () => qb }, seen };
}

describe('claimComposedUpload: o uso único da arte recapturada', () => {
  it('um UPDATE condicional em usedAt nulo, do id e do dono; uma linha afetada = ganhou', async () => {
    const { manager, seen } = claimBuilder(1);

    expect(await claimComposedUpload(manager as never, OFFER_USER_ID, OFFER_UPLOAD_ID)).toBe(true);

    const [sql, params] = seen.where;
    expect(sql).toContain('(metadata #>> :usedPath) IS NULL');
    expect(sql).toContain('"userId" = :userId');
    expect(params).toMatchObject({
      id: OFFER_UPLOAD_ID,
      userId: OFFER_USER_ID,
      key: 'composedUpload',
      usedPath: '{composedUpload,usedAt}',
    });
    expect(seen.set.metadata()).toContain("jsonb_set(metadata, '{composedUpload,usedAt}'");
    expect(new Date(seen.parameters.usedAt as string).toString()).not.toBe('Invalid Date');
  });

  it.each([
    ['nenhuma linha afetada (outro pedido ganhou a corrida)', 0],
    ['contagem ausente', undefined],
  ])('%s: perdeu', async (_n, affected) => {
    const { manager } = claimBuilder(affected);

    expect(await claimComposedUpload(manager as never, OFFER_USER_ID, OFFER_UPLOAD_ID)).toBe(false);
  });
});
