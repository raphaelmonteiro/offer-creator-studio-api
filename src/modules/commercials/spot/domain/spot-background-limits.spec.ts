import {
  backgroundBlock,
  backgroundCount,
  type SpotBackgroundAttempt,
} from './spot-background-limits';
import type { SpotBackgroundStatus } from './spot-background-status';

const attempts = (...statuses: SpotBackgroundStatus[]): SpotBackgroundAttempt[] =>
  statuses.map((status, index) => ({ id: `g${index}`, status }));

describe('backgroundCount', () => {
  it('conta as prontas e a que está gerando; a falha não conta (D-10)', () => {
    expect(backgroundCount(attempts('ready', 'ready', 'failed', 'generating'))).toBe(3);
    expect(backgroundCount([])).toBe(0);
  });
});

describe('backgroundBlock', () => {
  it('sem tentativa ou com poucas, o pedido pode sair', () => {
    expect(backgroundBlock([], 4)).toBeNull();
    expect(backgroundBlock(attempts('ready', 'ready', 'ready'), 4)).toBeNull();
  });

  it('com uma geração em andamento é "busy" com o id dela, antes de qualquer limite', () => {
    expect(backgroundBlock(attempts('ready', 'generating'), 2)).toEqual({
      kind: 'busy',
      generatingId: 'g1',
    });
  });

  it('prontas no máximo é "limit" com o máximo e a contagem', () => {
    expect(backgroundBlock(attempts('ready', 'ready', 'ready', 'ready'), 4)).toEqual({
      kind: 'limit',
      max: 4,
      count: 4,
    });
  });

  it('falha não devolve nem tira espaço: 3 prontas e 2 falhas ainda deixam pedir', () => {
    expect(backgroundBlock(attempts('ready', 'ready', 'ready', 'failed', 'failed'), 4)).toBeNull();
  });

  it('8 tentativas (2 × máximo) é "attempts", depois do limite de prontas', () => {
    const eight = attempts(
      'ready',
      'ready',
      'failed',
      'failed',
      'failed',
      'failed',
      'failed',
      'failed',
    );
    expect(backgroundBlock(eight, 4)).toEqual({ kind: 'attempts', max: 8, attempts: 8 });
    expect(backgroundBlock(eight.slice(1), 4)).toBeNull();
  });

  it('o limite configurado vale: máximo 2 com 2 prontas', () => {
    expect(backgroundBlock(attempts('ready', 'ready'), 2)).toEqual({
      kind: 'limit',
      max: 2,
      count: 2,
    });
  });
});
