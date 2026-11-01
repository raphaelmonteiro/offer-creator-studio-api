import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  Equals,
  IsArray,
  IsIn,
  IsOptional,
  IsUUID,
  Matches,
  ValidateNested,
} from 'class-validator';
import { SPOT_PIECE_FORMATS, SpotPieceFormat } from '../domain/spot-piece-layout';
import { SpotTypedItemDto } from './typed-offer.dto';

export class SpotSolidBackgroundDto {
  /** Só `solid` (gradiente e imagem ficam fora desta change). */
  @ApiProperty({ enum: ['solid'] }) @Equals('solid') type: 'solid';
  @ApiProperty({ example: '#1F4E79' }) @Matches(/^#[0-9a-fA-F]{6}$/) color: string;
}

/** `POST /commercials/spots/generated-art` (design 3.1). Contagem 1..max é regra (422), não forma. */
export class GeneratedSpotArtDto {
  @ValidateNested() @Type(() => SpotSolidBackgroundDto) background: SpotSolidBackgroundDto;
  @ApiProperty({ enum: SPOT_PIECE_FORMATS }) @IsIn(SPOT_PIECE_FORMATS) format: SpotPieceFormat;

  @ApiProperty({ type: [SpotTypedItemDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SpotTypedItemDto)
  items: SpotTypedItemDto[];

  @ApiPropertyOptional() @IsOptional() @IsUUID() clientId?: string;
}
