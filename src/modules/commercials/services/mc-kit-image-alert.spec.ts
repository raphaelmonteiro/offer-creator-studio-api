import { TerminalProviderError } from '../../../shared/providers/provider-errors';
import { kitImageAlertCode, recordKitImageAlertOnce } from './mc-kit-image-alert';

function setup(existing: unknown[]) {
  const manager = {
    query: jest.fn(async (sql: string) => (sql.includes('SELECT 1') ? existing : [])),
  };
  const dataSource = { transaction: (fn: (m: unknown) => unknown) => fn(manager) };
  const commercials = { appendEvent: jest.fn() };
  return { dataSource, commercials, manager };
}
const kit = { id: 'k1', userId: 'u1' };
const alert = { roundId: 'r1', errorCode: 'quota', scope: 'candidates' as const };

describe('admin_alert da imagem do personagem (B3)', () => {
  it('só saldo e chave alertam', () => {
    expect(kitImageAlertCode(new TerminalProviderError('x', 'quota'))).toBe('quota');
    expect(kitImageAlertCode(new TerminalProviderError('x', 'provider_auth'))).toBe(
      'provider_auth',
    );
    expect(kitImageAlertCode(new TerminalProviderError('x', 'content_policy'))).toBeNull();
    expect(kitImageAlertCode(new Error('quota'))).toBeNull();
  });

  it('grava um evento admin_alert do kit na primeira falha da rodada', async () => {
    const { dataSource, commercials } = setup([]);
    const line = await recordKitImageAlertOnce({ dataSource, commercials } as never, kit, alert);
    expect(line).toContain('ADMIN_ALERT quota kit=k1');
    expect(commercials.appendEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ refKind: 'kit', refId: 'k1', kind: 'admin_alert' }),
    );
  });

  it('rodada que já tem alerta não grava de novo', async () => {
    const { dataSource, commercials } = setup([{ '?column?': 1 }]);
    await expect(
      recordKitImageAlertOnce({ dataSource, commercials } as never, kit, alert),
    ).resolves.toBeNull();
    expect(commercials.appendEvent).not.toHaveBeenCalled();
  });
});
