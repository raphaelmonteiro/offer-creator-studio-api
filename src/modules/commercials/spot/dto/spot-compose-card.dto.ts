import { Type } from 'class-transformer';
import {
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
  ValidateIf,
} from 'class-validator';
import { SPOT_COMPOSE_SHAPE_MAX, SPOT_COMPOSE_TEXT_MAX } from '../domain/spot-compose-limits';
import { ValidateIfDefined } from '../../../../common/decorators/validate-if-defined.decorator';
import { NoControlChars } from './typed-offer.dto';
import { SpotComposeCardAdjustDto } from './spot-compose-card-adjust.dto';
import { SpotComposeImageCopiesDto } from './spot-compose-image-copies.dto';
import { SpotComposeRectDto } from './spot-compose-rect.dto';

/** Maior texto de preço aceito na forma; a regra do preço (> 0, legível) é do 422, não do DTO. */
const PRICE_TEXT_MAX = 20;

/**
 * Card do bloco de ofertas. O nome vazio e o preço ilegível chegam à regra (422 `SPOT_OFFER_NAME_UNREADABLE` e
 * `SPOT_OFFER_PRICE_UNREADABLE`, com o card em `details`); por isso o DTO só limita o tamanho. `originalPrice`,
 * `unit`, `badge` e `spokenOrder` aceitam `null` e ausente como "sem valor" (`normalizeComposeDescriptor`).
 */
export class SpotComposeCardDto {
  @IsUUID() id: string;
  /** `null` é o card ainda sem foto (importado da planilha): o rascunho guarda, o vídeo não sai. */
  @ValidateIf((_, value) => value !== null) @IsUUID() galleryImageId: string | null;
  @IsString() @MaxLength(SPOT_COMPOSE_TEXT_MAX.cardName) @NoControlChars() name: string;
  @IsString() @MaxLength(PRICE_TEXT_MAX) price: string;
  @IsOptional() @IsString() @MaxLength(PRICE_TEXT_MAX) originalPrice?: string | null;
  @IsOptional()
  @IsString()
  @MaxLength(SPOT_COMPOSE_TEXT_MAX.cardUnit)
  @NoControlChars()
  unit?: string | null;
  @IsOptional()
  @IsString()
  @MaxLength(SPOT_COMPOSE_TEXT_MAX.cardBadge)
  @NoControlChars()
  badge?: string | null;
  @IsOptional() @IsInt() @Min(1) @Max(SPOT_COMPOSE_SHAPE_MAX.cards) spokenOrder?: number | null;
  @IsObject() @ValidateNested() @Type(() => SpotComposeRectDto) rect: SpotComposeRectDto;
  /** Ajuste manual só deste card; ausente segue o geral. */
  @ValidateIfDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => SpotComposeCardAdjustDto)
  adjust?: SpotComposeCardAdjustDto;
  /** Cópias da foto do card; ausente é uma só foto. `null` é 400. */
  @ValidateIfDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => SpotComposeImageCopiesDto)
  imageCopies?: SpotComposeImageCopiesDto;
}
