import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { VoiceDeliveryDto } from '../../dto/voice-preview.dto';

/** Corpo dos comandos que só carregam a revisão (escolher vista mestre, aprovar). */
export class BibleRevisionDto {
  @IsInt() @Min(1) expectedRevision: number;
}

export class BibleSheetItemDto {
  @IsString() @MaxLength(300) en: string;
  @IsOptional() @IsString() @MaxLength(300) pt?: string;
}

/** Ficha canônica do kit, parcial: só os campos que o operador edita. */
export class BibleCanonicalPatchDto {
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) traits?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(12) @IsString({ each: true }) colors?: string[];
  @IsOptional() @IsString() @MaxLength(240) style?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) doNots?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(12) @IsString({ each: true }) accessories?: string[];
}

export class BibleSheetPatchDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => BibleCanonicalPatchDto)
  canonical?: BibleCanonicalPatchDto;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => BibleSheetItemDto)
  wardrobe?: BibleSheetItemDto[];
  @IsOptional()
  @ValidateNested()
  @Type(() => BibleSheetItemDto)
  proportions?: BibleSheetItemDto | null;
  @IsOptional() @IsString() @MaxLength(300) subject?: string;
  @IsOptional() @IsString() @MaxLength(300) subjectPt?: string;
}

export class BibleLexiconEntryDto {
  @IsString() term: string;
  @IsString() say: string;
}

/** `PATCH characters/:kitId/bible` (design 6). Limites do léxico são regra (422), não forma. */
export class PatchBibleDto {
  @IsInt() @Min(1) expectedRevision: number;
  @IsOptional() @ValidateNested() @Type(() => BibleSheetPatchDto) sheet?: BibleSheetPatchDto;
  /** Id da linha do catálogo (`GET voices`) ou o id do fornecedor: sempre resolvido por `VOICE_NOT_IN_CATALOG`. */
  @IsOptional() @IsString() @MaxLength(100) voiceId?: string;
  @IsOptional() @ValidateNested() @Type(() => VoiceDeliveryDto) voiceDelivery?: VoiceDeliveryDto;
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => BibleLexiconEntryDto)
  lexicon?: BibleLexiconEntryDto[];
}

export class MasterViewDto {
  @IsOptional() @IsString() @MaxLength(500) adjustments?: string;
}
