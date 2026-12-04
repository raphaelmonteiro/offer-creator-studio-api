/** Estados de uma geração de fundo por IA do modo "Compor a peça" (change 58, D-11). Os mesmos do check da tabela. */
export const SPOT_BACKGROUND_STATUSES = ['generating', 'ready', 'failed'] as const;
export type SpotBackgroundStatus = (typeof SPOT_BACKGROUND_STATUSES)[number];

/** Uma geração `generating` há mais que isto vira `failed` com `JOB_EXPIRED` na próxima leitura ou pedido (D-21). */
export const SPOT_BACKGROUND_EXPIRE_MS = 5 * 60 * 1000;

/** Códigos de `failureCode` que a lista devolve (contrato da 58, "GET …/backgrounds"). */
export const SPOT_BACKGROUND_FAILURE_CODES = [
  'PROVIDER_QUOTA',
  'PROVIDER_CONTENT_POLICY',
  'PROVIDER_TIMEOUT',
  'PROVIDER_ERROR',
  'JOB_EXPIRED',
  'PROVIDER_RESPONSE_LOST',
] as const;
export type SpotBackgroundFailureCode = (typeof SPOT_BACKGROUND_FAILURE_CODES)[number];
