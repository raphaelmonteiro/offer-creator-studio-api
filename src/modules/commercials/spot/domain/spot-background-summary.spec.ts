import { summarizeBackgrounds } from './spot-background-summary';
import type { SpotBackgroundStatus } from './spot-background-status';

const of = (...statuses: SpotBackgroundStatus[]) => statuses.map((status) => ({ status }));
const CONFIG = { max: 4, unitUsd: 0.13 };

describe('summarizeBackgrounds', () => {
  it('rascunho sem geração: tudo zerado e o saldo é o máximo', () => {
    expect(summarizeBackgrounds([], CONFIG)).toEqual({
      count: 0,
      readyCount: 0,
      max: 4,
      remaining: 4,
      attempts: 0,
      unitUsd: 0.13,
      spentUsd: 0,
      generating: false,
    });
  });

  it('2 prontas: count 2, restam 2 e o gasto estimado é 2 × 0,13 = 0,26', () => {
    expect(summarizeBackgrounds(of('ready', 'ready'), CONFIG)).toEqual({
      count: 2,
      readyCount: 2,
      max: 4,
      remaining: 2,
      attempts: 2,
      unitUsd: 0.13,
      spentUsd: 0.26,
      generating: false,
    });
  });

  it('2 prontas e 1 falha: a falha conta nas tentativas, não nas imagens nem no gasto', () => {
    expect(summarizeBackgrounds(of('ready', 'failed', 'ready'), CONFIG)).toMatchObject({
      count: 2,
      readyCount: 2,
      remaining: 2,
      attempts: 3,
      spentUsd: 0.26,
      generating: false,
    });
  });

  it('1 gerando: conta nas imagens da peça, não no gasto, e generating é verdadeiro', () => {
    expect(summarizeBackgrounds(of('ready', 'ready', 'generating'), CONFIG)).toMatchObject({
      count: 3,
      readyCount: 2,
      remaining: 1,
      attempts: 3,
      spentUsd: 0.26,
      generating: true,
    });
  });

  it('limite configurado em 2 com 2 prontas: saldo 0; limite que baixou abaixo das prontas não fica negativo', () => {
    expect(summarizeBackgrounds(of('ready', 'ready'), { max: 2, unitUsd: 0.13 })).toMatchObject({
      max: 2,
      count: 2,
      remaining: 0,
    });
    expect(
      summarizeBackgrounds(of('ready', 'ready', 'ready'), { max: 2, unitUsd: 0.13 }).remaining,
    ).toBe(0);
  });

  it('o gasto arredonda a 2 casas (3 × 0,1 não vira 0,30000000000000004) e acompanha a estimativa configurada', () => {
    expect(
      summarizeBackgrounds(of('ready', 'ready', 'ready'), { max: 4, unitUsd: 0.1 }).spentUsd,
    ).toBe(0.3);
    expect(summarizeBackgrounds(of('ready', 'ready'), { max: 4, unitUsd: 0.2 })).toMatchObject({
      unitUsd: 0.2,
      spentUsd: 0.4,
    });
    expect(summarizeBackgrounds(of('ready'), { max: 4, unitUsd: 0 }).spentUsd).toBe(0);
  });
});
