import { HttpException, HttpStatus } from '@nestjs/common';
import { SpotPlanError } from './spot-planner';

/** Recusa de regra do spot (422 com `code`; mensagem em pt-BR). Só carrega dado: o service converte em HTTP. */
export class SpotRuleError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'SpotRuleError';
  }
}

/** `SpotRuleError`/`SpotPlanError` → 422 `{ code, message, details }`; qualquer outro erro segue como veio. */
export function spotErrorToHttp(err: unknown): unknown {
  if (err instanceof SpotRuleError || err instanceof SpotPlanError) {
    return new HttpException(
      { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) },
      HttpStatus.UNPROCESSABLE_ENTITY,
    );
  }
  return err;
}

/** Violação de UNIQUE do Postgres (23505): corrida entre duas requisições (R2 da revisão). */
export function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; driverError?: { code?: string } };
  return e?.code === '23505' || e?.driverError?.code === '23505';
}
