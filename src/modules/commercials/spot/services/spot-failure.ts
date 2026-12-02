import {
  TerminalProviderError,
  TransientProviderError,
} from '../../../../shared/providers/provider-errors';
import {
  MC_FAILURE_GENERIC_MESSAGE,
  mcFailurePresentation,
} from '../../domain/mc-failure-messages';
import { SpotRuleError } from '../domain/spot-errors';
import { SpotPlanError } from '../domain/spot-planner';

/** `mc_spot_versions.failure` (design 12.2): código e texto pt-BR do catálogo, sem fornecedor/saldo/HTTP. */
export interface SpotFailureRecord {
  code: string;
  message: string;
  action: 'refazer' | 'tentar_mais_tarde' | 'ajustar_cena' | null;
  at: string;
}

const ALERTING_CODES = new Set(['quota', 'provider_auth']);

/**
 * Erro do worker → falha da versão. Regra do spot (`SpotRuleError`/`SpotPlanError`) já traz o texto
 * pt-BR e pede ajuste; erro de fornecedor usa o catálogo; qualquer outro vira o texto genérico.
 * `alert` = falta de saldo/chave: um `admin_alert` por spot.
 */
export function spotFailureFrom(err: unknown): { failure: SpotFailureRecord; alert: boolean } {
  const at = new Date().toISOString();
  if (err instanceof SpotRuleError || err instanceof SpotPlanError) {
    return {
      failure: { code: err.code, message: err.message, action: 'ajustar_cena', at },
      alert: false,
    };
  }
  const code =
    err instanceof TerminalProviderError
      ? err.code
      : err instanceof TransientProviderError
        ? 'provider_transient'
        : 'compile_failed';
  const presentation = mcFailurePresentation(code);
  return {
    failure: {
      code,
      message: presentation?.message ?? MC_FAILURE_GENERIC_MESSAGE,
      action: presentation ? presentation.action : 'refazer',
      at,
    },
    alert: ALERTING_CODES.has(code),
  };
}
