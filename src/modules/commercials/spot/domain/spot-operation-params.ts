import { HttpException, HttpStatus } from '@nestjs/common';
import { isRecord } from './is-record';
import { hasXmlForbiddenChar } from './spot-piece-text';
import { SPOT_PRESETS, SpotBox, SpotPreset } from './spot-document';
import {
  SPOT_PIECE_NAME_MAX,
  SPOT_PIECE_UNIT_MAX,
  SPOT_TYPED_PRICE_PATTERN,
} from './spot-piece-descriptor';
import { SpotOperation } from './spot-quote';

/** `params` já validado de cada operação (design 7.5). */
export type SpotOperationParams =
  | { operation: 'produce' | 'generate_another' }
  | {
      operation: 'update_offer';
      offerBeatId: string;
      /** Oferta do catálogo (beat `catalog`). */
      productId?: string;
      /** Oferta digitada (beat `typed`): valores novos; ausente = não muda. */
      name?: string;
      price?: string;
      unit?: string;
      /** Só no spot composto: o upload da arte recapturada (`POST /spots/:id/composed-art`); `null` vale como ausente. */
      composedArtUploadId?: string;
    }
  | { operation: 'edit_script'; opening?: string; closing?: string }
  | { operation: 'set_region'; region: SpotBox }
  | { operation: 'set_preset'; preset: SpotPreset };

const bad = (message: string) =>
  new HttpException({ code: 'VALIDATION_ERROR', message }, HttpStatus.BAD_REQUEST);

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

/** Texto digitado de `update_offer`: aparado; vazio só vale para a unidade (limpa). */
function typedField(
  value: unknown,
  field: 'name' | 'price' | 'unit',
): { [key: string]: string } | Record<string, never> {
  if (value === undefined) return {};
  const limit = { name: SPOT_PIECE_NAME_MAX, price: 20, unit: SPOT_PIECE_UNIT_MAX }[field];
  const trimmed = typeof value === 'string' ? value.trim() : null;
  const minLength = field === 'unit' ? 0 : 1;
  if (trimmed === null || trimmed.length < minLength || trimmed.length > limit) {
    throw bad(`${field}: texto de ${minLength} a ${limit} caracteres.`);
  }
  if (hasXmlForbiddenChar(trimmed)) throw bad(`${field}: não pode ter caracteres de controle.`);
  if (field === 'price' && !SPOT_TYPED_PRICE_PATTERN.test(trimmed)) {
    throw bad('price: use o formato 24,90 (até 4 dígitos e 2 casas).');
  }
  return { [field]: trimmed };
}

/** `composedArtUploadId` do `update_offer`: `null` vale como ausente (L-24); o que não for uuid é 400. */
function composedArtUploadOf(value: unknown): { composedArtUploadId?: string } {
  if (value === undefined || value === null) return {};
  return { composedArtUploadId: uuidOf(value, 'composedArtUploadId') };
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
        ...typedField(params.name, 'name'),
        ...typedField(params.price, 'price'),
        ...typedField(params.unit, 'unit'),
        ...composedArtUploadOf(params.composedArtUploadId),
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
