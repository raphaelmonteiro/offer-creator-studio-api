import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  MaxLength,
  ValidationOptions,
  registerDecorator,
} from 'class-validator';
import { hasXmlForbiddenChar } from '../domain/spot-piece-text';
import {
  SPOT_PIECE_NAME_MAX,
  SPOT_PIECE_UNIT_MAX,
  SPOT_TYPED_PRICE_PATTERN,
} from '../domain/spot-piece-descriptor';

export const trimmed = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
export const emptyToUndefined = ({ value }: { value: unknown }) => {
  const text = typeof value === 'string' ? value.trim() : value;
  return text === '' ? undefined : text;
};

/** Texto sem caracteres de controle (proibidos em XML 1.0; quebrariam o SVG da peça): 400. */
export function NoControlChars(options?: ValidationOptions): PropertyDecorator {
  return (target, propertyName) =>
    registerDecorator({
      name: 'noControlChars',
      target: target.constructor,
      propertyName: propertyName as string,
      options: {
        message: '$property não pode ter caracteres de controle.',
        ...options,
      },
      validator: {
        validate: (value: unknown) => typeof value !== 'string' || !hasXmlForbiddenChar(value),
      },
    });
}

/** Regras de forma do nome digitado (única fonte para `SpotTypedItemDto` e `SpotOfferDto`). */
export function TypedNameRules(): PropertyDecorator {
  return applyAll(Transform(trimmed), IsString(), Length(1, SPOT_PIECE_NAME_MAX), NoControlChars());
}

export function TypedPriceRules(): PropertyDecorator {
  return applyAll(Transform(trimmed), IsString(), Matches(SPOT_TYPED_PRICE_PATTERN));
}

export function TypedUnitRules(): PropertyDecorator {
  return applyAll(
    IsOptional(),
    Transform(emptyToUndefined),
    IsString(),
    MaxLength(SPOT_PIECE_UNIT_MAX),
    NoControlChars(),
  );
}

function applyAll(...decorators: PropertyDecorator[]): PropertyDecorator {
  return (target, key) => decorators.forEach((decorate) => decorate(target, key));
}

/**
 * Item digitado (peça montada e oferta digitada do spot): foto da galeria + nome + preço + unidade.
 * Forma = 400; nome ilegível, preço zero e foto inexistente são regras (422/404) do service.
 */
export class SpotTypedItemDto {
  @ApiProperty() @IsUUID() galleryImageId: string;

  @ApiProperty({ maxLength: SPOT_PIECE_NAME_MAX })
  @TypedNameRules()
  name: string;

  /** Texto digitado ("24,90" ou "24.9"); normalizado para "24,90". */
  @ApiProperty({ example: '24,90' })
  @TypedPriceRules()
  price: string;

  @ApiPropertyOptional({ maxLength: SPOT_PIECE_UNIT_MAX })
  @TypedUnitRules()
  unit?: string;
}
