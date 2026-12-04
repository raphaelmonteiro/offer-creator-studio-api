/** US$ em 6 casas: a precisão das contas de custo do spot (tarifas por segundo, por mil letras e por hora). */
export const usd6 = (value: number): number => Math.round(value * 1e6) / 1e6;

/** US$ para cima no centavo, sem subir por ruído de ponto flutuante: 2,4375 vira 2,44 e 2,40 fica 2,40 (o `+ 0` troca o -0 de zero por 0). */
export const ceilCent = (usd: number): number => Math.ceil(usd6(usd) * 100 - 1e-9) / 100 + 0;
