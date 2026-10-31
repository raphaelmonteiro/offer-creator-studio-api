import { HttpException, HttpStatus } from '@nestjs/common';
import { SPOT_PRESETS, SpotBox, SpotPreset } from './spot-document';
import { SpotOperation } from './spot-quote';

/** `params` já validado de cada operação (design 7.5). */
export type SpotOperationParams =
  | { operation: 'produce' | 'generate_another' }
  | { operation: 'update_offer'; offerBeatId: string; productId?: string }
  | { operation: 'edit_script'; opening?: string; closing?: string }
  | { operation: 'set_region'; region: SpotBox }
  | { operation: 'set_preset'; preset: SpotPreset };

const bad = (message: string) =>
  new HttpException({ code: 'VALIDATION_ERROR', message }, HttpStatus.BAD_REQUEST);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function text(value: unknown, field: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.trim().length < 1 || value.trim().length > 140) {
    throw bad(`${field}: texto de 1 a 140 caracteres.`);
  }
  return value.trim();
}

function boxOf(value: unknown): SpotBox {
  if (!isRecord(value)) throw bad('region: informe { x, y, w, h }.');
  const box = { x: Number(value.x), y: Number(value.y), w: Number(value.w), h: Number(value.h) };
  if (![box.x, box.y, box.w, box.h].every(Number.isFinite) || box.w <= 0 || box.h <= 0) {
    throw bad('region: x, y, w e h devem ser números (w e h positivos).');
  }
  return box;
}

function uuidOf(value: unknown, field: string): string {
  const ok =
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
  if (!ok) throw bad(`${field}: id inválido.`);
  return value as string;
}

/** Validação da forma de `params` por operação; forma errada é 400 (regra de negócio vem depois, 422). */
export function parseOperationParams(operation: SpotOperation, raw: unknown): SpotOperationParams {
  const params = isRecord(raw) ? raw : {};
  switch (operation) {
    case 'update_offer':
      return {
        operation,
        offerBeatId: uuidOf(params.offerBeatId, 'offerBeatId'),
        ...(params.productId === undefined
          ? {}
          : { productId: uuidOf(params.productId, 'productId') }),
      };
    case 'edit_script': {
      const opening = text(params.opening, 'opening');
      const closing = text(params.closing, 'closing');
      if (opening === undefined && closing === undefined) {
        throw bad('edit_script: informe opening e/ou closing.');
      }
      return { operation, opening, closing };
    }
    case 'set_region':
      return { operation, region: boxOf(params.region) };
    case 'set_preset':
      if (!(SPOT_PRESETS as readonly string[]).includes(String(params.preset))) {
        throw bad(`preset: um de ${SPOT_PRESETS.join(', ')}.`);
      }
      return { operation, preset: params.preset as SpotPreset };
    default:
      return { operation };
  }
}
