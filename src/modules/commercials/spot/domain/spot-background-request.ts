import { isUUID } from 'class-validator';
import { isRecord } from './is-record';
import { backgroundRequestInvalid } from './spot-background-errors';
import { SPOT_COMPOSE_TEXT_MAX } from './spot-compose-limits';
import { SPOT_PIECE_FORMATS, SpotPieceFormat } from './spot-piece-layout';

/** O pedido de um fundo por IA como a regra o usa: `prompt` já sem as pontas. */
export interface SpotBackgroundRequest {
  requestKey: string;
  format: SpotPieceFormat;
  prompt: string;
  /** O fundo gerado que este pedido ajusta; ausente no fundo criado do zero. */
  parentId?: string;
}

const FIELDS = ['requestKey', 'format', 'prompt', 'parentId'];

const isFormat = (value: unknown): value is SpotPieceFormat =>
  (SPOT_PIECE_FORMATS as readonly unknown[]).includes(value);

/** O trecho da descrição depois do trim, de 1 a 300 letras, ou `null`. */
function promptOf(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const prompt = value.trim();
  return prompt.length >= 1 && prompt.length <= SPOT_COMPOSE_TEXT_MAX.aiPrompt ? prompt : null;
}

const isId = (value: unknown): value is string => typeof value === 'string' && isUUID(value);

/** `parentId` é opcional: ausente passa; `null` ou outra coisa que não seja uuid é 400. */
function parentOf(body: Record<string, unknown>): { parentId?: string } {
  if (!('parentId' in body)) return {};
  if (!isId(body.parentId)) throw backgroundRequestInvalid('parentId');
  return { parentId: body.parentId };
}

/**
 * Lê o corpo de `POST …/drafts/:id/backgrounds`: `requestKey` uuid, `format` `9:16` ou `4:5` e `prompt` de 1 a 300
 * letras depois do trim. Campo ausente, `null`, de outro tipo ou a mais é 400 `SPOT_COMPOSE_BACKGROUND_REQUEST_INVALID`
 * com `details.field` (L-24: `null` nunca vale como ausente). A regra é própria porque o pipe global responde só
 * `BAD_REQUEST`, e o contrato pede o código do fundo.
 */
export function parseBackgroundRequest(body: unknown): SpotBackgroundRequest {
  if (!isRecord(body)) throw backgroundRequestInvalid('body');
  const extra = Object.keys(body).find((key) => !FIELDS.includes(key));
  if (extra !== undefined) throw backgroundRequestInvalid(extra);
  const { requestKey, format } = body;
  if (!isId(requestKey)) throw backgroundRequestInvalid('requestKey');
  if (!isFormat(format)) throw backgroundRequestInvalid('format');
  const prompt = promptOf(body.prompt);
  if (prompt === null) throw backgroundRequestInvalid('prompt');
  return { requestKey, format, prompt, ...parentOf(body) };
}
