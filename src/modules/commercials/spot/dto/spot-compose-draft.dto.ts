import { Type } from 'class-transformer';
import {
  IsDefined,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { ValidateIfDefined } from '../../../../common/decorators/validate-if-defined.decorator';
import { SPOT_PRESETS, SPOT_TIERS, SpotPreset } from '../domain/spot-document';
import { SpotTier } from '../entities/mc-spot.entity';
import { SPOT_COMPOSE_TEXT_MAX } from '../domain/spot-compose-limits';
import { SpotComposeDescriptorDto } from './spot-compose-descriptor.dto';

const TITLE = { min: 1, max: SPOT_COMPOSE_TEXT_MAX.title };
const NOT_BLANK = { message: 'title não pode ser só espaços.' };

/**
 * `POST /commercials/spots/compose/drafts`. `title`, `tier`, `preset` e `document` são opcionais, mas
 * `null` em qualquer um é 400 (L-24): ausente vale o padrão (peça nova, D-13; `economico` e `apresenta`, D-22).
 */
export class CreateSpotComposeDraftDto {
  @IsUUID() creationKey: string;
  @ValidateIfDefined()
  @IsString()
  @Length(TITLE.min, TITLE.max)
  @Matches(/\S/, NOT_BLANK)
  title?: string;
  @ValidateIfDefined() @IsIn(SPOT_TIERS) tier?: SpotTier;
  @ValidateIfDefined() @IsIn(SPOT_PRESETS) preset?: SpotPreset;
  @ValidateIfDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => SpotComposeDescriptorDto)
  document?: SpotComposeDescriptorDto;
}

/** `PUT .../drafts/:id`: o corpo é o rascunho inteiro, então tudo é obrigatório e `null` é 400 (D-22). */
export class SaveSpotComposeDraftDto {
  @IsUUID() mutationId: string;
  @IsInt() @Min(1) expectedRevision: number;
  @IsString() @Length(TITLE.min, TITLE.max) @Matches(/\S/, NOT_BLANK) title: string;
  @IsIn(SPOT_TIERS) tier: SpotTier;
  @IsIn(SPOT_PRESETS) preset: SpotPreset;
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => SpotComposeDescriptorDto)
  document: SpotComposeDescriptorDto;
}

/** `POST .../validate`: confere o descritor sem gravar. */
export class ValidateSpotComposeDto {
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => SpotComposeDescriptorDto)
  document: SpotComposeDescriptorDto;
}

/** `GET .../drafts?page=&limit=`: 20 por página, `limit` até 50 (D-21). */
export class ListSpotComposeDraftsQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit?: number;
}
