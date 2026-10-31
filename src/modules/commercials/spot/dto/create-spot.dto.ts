import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { MC_SOURCE_ART_KINDS, McSourceArtKind } from '../../domain/mc-types';
import {
  SPOT_COVERAGE_KINDS,
  SPOT_PRESETS,
  SpotCoverageKind,
  SpotPreset,
} from '../domain/spot-document';

export class SpotBoxDto {
  @IsNumber() @Min(0) @Max(1) x: number;
  @IsNumber() @Min(0) @Max(1) y: number;
  @IsNumber() @Min(0) @Max(1) w: number;
  @IsNumber() @Min(0) @Max(1) h: number;
}

export class SpotTextStyleDto {
  @IsString() @Length(1, 80) fontFamily: string;
  @IsIn([400, 500, 700, 900]) weight: 400 | 500 | 700 | 900;
  @IsString() @Length(4, 9) colorHex: string;
  @IsString() @Length(4, 9) bgHex: string;
  @IsIn(['left', 'center', 'right']) align: 'left' | 'center' | 'right';
}

export class SpotSourceArtDto {
  @IsIn(MC_SOURCE_ART_KINDS) kind: McSourceArtKind;
  @IsString() @Length(1, 64) id: string;
  @IsOptional() @IsInt() @Min(0) pageIndex?: number;
}

export class SpotOfferDto {
  @ApiProperty() @IsUUID() productId: string;
}

export class SpotCoverageRegionDto {
  @IsIn(SPOT_COVERAGE_KINDS) kind: SpotCoverageKind;
  @ValidateNested() @Type(() => SpotBoxDto) box: SpotBoxDto;
  /** Posição (0-based) em `offers` a que o bloco pertence (price/name/photo). */
  @IsOptional() @IsInt() @Min(0) offerIndex?: number;
  @IsOptional() @ValidateNested() @Type(() => SpotTextStyleDto) textStyle?: SpotTextStyleDto;
}

export class SpotCoverageDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SpotCoverageRegionDto)
  regions: SpotCoverageRegionDto[];
}

export class SpotFinishDto {
  @IsOptional() @IsBoolean() vignette?: boolean;
  @IsOptional() @IsIn(['none', 'chroma_default']) backgroundPreset?: 'none' | 'chroma_default';
  @IsOptional() @IsIn(['instagram', 'whatsapp']) channel?: 'instagram' | 'whatsapp';
}

/** `POST /commercials/spots` (design 7.4). Regras de negócio (422) ficam no service. */
export class CreateSpotDto {
  @ApiProperty() @IsString() @Length(1, 120) title: string;

  /** Arte rasterizada (`POST /commercials/art`); sempre obrigatória (D21 do design). */
  @ApiProperty() @IsUUID() artAssetId: string;

  /** Arte nascida no Chroma: marca `art.kind = 'chroma'` e a cobertura como `layout`. */
  @ApiPropertyOptional()
  @IsOptional()
  @ValidateNested()
  @Type(() => SpotSourceArtDto)
  sourceArt?: SpotSourceArtDto;

  @ApiProperty() @IsUUID() kitId: string;
  @IsOptional() @IsInt() @Min(1) bibleVersion?: number;
  @IsOptional() @IsIn(['economico', 'premium']) tier?: 'economico' | 'premium';
  @IsOptional() @IsIn(['over_art', 'full_frame']) mode?: 'over_art' | 'full_frame';
  @IsOptional() @IsIn(['art_as_is', 'composite']) contextSource?: 'art_as_is' | 'composite';
  @IsOptional() @ValidateNested() @Type(() => SpotBoxDto) region?: SpotBoxDto;

  /** Contagem 1..6 é regra (422 `SPOT_OFFER_COUNT_INVALID`), não forma. */
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SpotOfferDto)
  offers: SpotOfferDto[];

  @IsOptional() @IsString() @Length(1, 140) opening?: string;
  @IsOptional() @IsString() @Length(1, 140) closing?: string;
  @IsOptional() @IsIn(SPOT_PRESETS) preset?: SpotPreset;
  @IsOptional() @ValidateNested() @Type(() => SpotCoverageDto) coverage?: SpotCoverageDto;
  @IsOptional() @ValidateNested() @Type(() => SpotFinishDto) finish?: SpotFinishDto;
}

export class ListSpotsQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
  @IsOptional() @IsString() status?: string;
}
