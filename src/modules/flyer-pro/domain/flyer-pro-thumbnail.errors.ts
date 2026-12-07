import { HttpStatus } from '@nestjs/common';
import { flyerProError } from './flyer-pro.errors';

/** A miniatura enviada não serve (sem arquivo, formato, tamanho ou imagem ilegível): 422 com a razão em pt-BR. */
export const flyerProThumbnailInvalid = (message: string) =>
  flyerProError(HttpStatus.UNPROCESSABLE_ENTITY, 'FLYER_PRO_THUMBNAIL_INVALID', message);
