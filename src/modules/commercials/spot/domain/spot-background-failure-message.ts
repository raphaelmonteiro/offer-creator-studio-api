import type { SpotBackgroundFailureCode } from './spot-background-status';

const UNAVAILABLE =
  'O gerador de fundos está indisponível no momento. Use cor ou degradê, que não têm custo.';
const POLICY =
  'A IA recusou esta descrição. Escreva o fundo de outro jeito, sem marcas, pessoas nem temas sensíveis.';
const GENERIC = 'Não foi possível gerar este fundo. Tente de novo ou use cor ou degradê.';

const MESSAGES: Record<SpotBackgroundFailureCode, string> = {
  PROVIDER_QUOTA: UNAVAILABLE,
  PROVIDER_CONTENT_POLICY: POLICY,
  PROVIDER_TIMEOUT: GENERIC,
  PROVIDER_ERROR: GENERIC,
  JOB_EXPIRED: GENERIC,
  PROVIDER_RESPONSE_LOST: GENERIC,
};

/** A mensagem em pt-BR que a lista devolve em `failureMessage` para cada código (D-18); a tela só a mostra. */
export function backgroundFailureMessage(code: SpotBackgroundFailureCode): string {
  return MESSAGES[code];
}
