import { HttpException, HttpStatus } from '@nestjs/common';
import {
  type SpotBackgroundRefusal,
  spotBackgroundRefusalMessage,
} from './spot-background-prompt-refusal';

/** Erros das rotas de fundo por IA (change 58): envelope `{ code, message, details }` com mensagem em pt-BR. */
function backgroundError(
  status: HttpStatus,
  code: string,
  message: string,
  details?: Record<string, unknown>,
): HttpException {
  return new HttpException({ code, message, ...(details ? { details } : {}) }, status);
}

/** Corpo do pedido mal formado; `field` é o campo que falhou. */
export const backgroundRequestInvalid = (field: string): HttpException =>
  backgroundError(
    HttpStatus.BAD_REQUEST,
    'SPOT_COMPOSE_BACKGROUND_REQUEST_INVALID',
    'Pedido de fundo inválido.',
    { field },
  );

export const backgroundPromptRefused = (refusal: SpotBackgroundRefusal): HttpException =>
  backgroundError(
    HttpStatus.UNPROCESSABLE_ENTITY,
    'SPOT_COMPOSE_BACKGROUND_PROMPT_REFUSED',
    spotBackgroundRefusalMessage(refusal),
    { category: refusal.category, match: refusal.match },
  );

export const backgroundBusy = (generatingId: string): HttpException =>
  backgroundError(
    HttpStatus.CONFLICT,
    'SPOT_COMPOSE_BACKGROUND_BUSY',
    'Um fundo ainda está sendo gerado. Espere ele ficar pronto.',
    { generatingId },
  );

/** "1 imagem" ou "as N imagens": o número que o limite configurado deixa no texto. */
const imagesOf = (max: number): string => (max === 1 ? '1 imagem' : `as ${max} imagens`);

/** O fundo a ajustar não é um fundo pronto desta peça no mesmo formato. */
export const backgroundParentInvalid = (): HttpException =>
  backgroundError(
    HttpStatus.UNPROCESSABLE_ENTITY,
    'SPOT_COMPOSE_BACKGROUND_PARENT_INVALID',
    'Não dá para ajustar essa imagem neste formato. Escolha outra ou comece uma imagem nova.',
  );

/** O limite de imagens da peça (prontas mais em andamento); código próprio, diferente do `SPOT_COMPOSE_BACKGROUNDS_LIMIT` do descritor (56 D-25). */
export const backgroundLimitReached = (max: number, count: number): HttpException =>
  backgroundError(
    HttpStatus.UNPROCESSABLE_ENTITY,
    'SPOT_COMPOSE_BACKGROUND_LIMIT_REACHED',
    `Esta peça já usou ${imagesOf(max)} por IA. Escolha um dos fundos gerados, ou use cor ou degradê, que não têm custo.`,
    { max, count },
  );

export const backgroundAttemptsLimit = (max: number, attempts: number): HttpException =>
  backgroundError(
    HttpStatus.UNPROCESSABLE_ENTITY,
    'SPOT_COMPOSE_BACKGROUND_ATTEMPTS_LIMIT',
    'O gerador de fundos falhou muitas vezes nesta peça. Use cor ou degradê, que não têm custo.',
    { max, attempts },
  );
