import { Type } from 'class-transformer';
import {
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Min,
  ValidateNested,
} from 'class-validator';
import { SPOT_PRESETS, SpotPreset } from '../domain/spot-document';
import {
  SpotBoxDto,
  SpotCoverageDto,
  SpotCoverageRegionDto,
  SpotFinishDto,
  SpotCatalogOfferDto,
} from './create-spot.dto';
import { SPOT_COMPOSE_TEXT_MAX } from '../domain/spot-compose-limits';

/** `PATCH /commercials/spots/:id/draft` (design 7.4): tudo opcional, exceto a revisão lida pelo cliente. */
export class UpdateSpotDraftDto {
  @IsInt() @Min(1) expectedRevision: number;
  @IsOptional() @IsString() @Length(1, 120) title?: string;
  @IsOptional() @IsIn(['economico', 'premium']) tier?: 'economico' | 'premium';
  @IsOptional() @IsIn(['over_art', 'full_frame']) mode?: 'over_art' | 'full_frame';
  @IsOptional() @IsIn(['art_as_is', 'composite']) contextSource?: 'art_as_is' | 'composite';
  @IsOptional() @ValidateNested() @Type(() => SpotBoxDto) region?: SpotBoxDto;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SpotCatalogOfferDto)
  offers?: SpotCatalogOfferDto[];

  /** Texto vazio remove a abertura/fechamento. */
  @IsOptional() @IsString() @Length(0, SPOT_COMPOSE_TEXT_MAX.opening) opening?: string;
  @IsOptional() @IsString() @Length(0, SPOT_COMPOSE_TEXT_MAX.closing) closing?: string;
  @IsOptional() @IsIn(SPOT_PRESETS) preset?: SpotPreset;
  @IsOptional() @ValidateNested() @Type(() => SpotCoverageDto) coverage?: SpotCoverageDto;
  @IsOptional() @ValidateNested() @Type(() => SpotFinishDto) finish?: SpotFinishDto;
}

/** `POST /commercials/spots/:id/region/validate` (design 7.3, rota 7): sem custo, sem gravar. */
export class ValidateRegionDto {
  @ValidateNested() @Type(() => SpotBoxDto) region: SpotBoxDto;

  /** Cobertura em edição na tela (ainda não gravada); ausente = a do documento. */
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SpotCoverageRegionDto)
  coverage?: SpotCoverageRegionDto[];
}
