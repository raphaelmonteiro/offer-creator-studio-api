import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsObject,
  IsOptional,
  IsUUID,
  ValidateNested,
} from 'class-validator';
import {
  SPOT_COMPOSE_ARRANGEMENTS,
  SPOT_COMPOSE_SCHEMA_VERSION,
  SpotComposeArrangement,
} from '../domain/spot-compose-descriptor';
import { SPOT_COMPOSE_SHAPE_MAX } from '../domain/spot-compose-limits';
import { SPOT_PIECE_FORMATS, SpotPieceFormat } from '../domain/spot-piece-layout';
import { SpotComposeBackgroundBlockDto } from './spot-compose-background-block.dto';
import { SpotComposeBlockBaseDto } from './spot-compose-block-base.dto';
import { SpotComposeCharacterBlockDto } from './spot-compose-character-block.dto';
import { ValidateIfDefined } from '../../../../common/decorators/validate-if-defined.decorator';
import { SpotComposeHighlightDto } from './spot-compose-highlight.dto';
import { SpotComposeFooterBlockDto } from './spot-compose-footer-block.dto';
import { SpotComposeHeaderBlockDto } from './spot-compose-header-block.dto';
import { SpotComposeOffersBlockDto } from './spot-compose-offers-block.dto';
import { SpotComposeSpeechDto } from './spot-compose-speech.dto';

export type SpotComposeBlockDto =
  | SpotComposeBackgroundBlockDto
  | SpotComposeHeaderBlockDto
  | SpotComposeOffersBlockDto
  | SpotComposeFooterBlockDto
  | SpotComposeCharacterBlockDto;

/**
 * Descritor da peça composta como chega (`schemaVersion: 1`). Forma = 400. `clientId` e `arrangement` aceitam
 * `null` e ausente como "sem cliente" e "sem arranjo"; `format`, `speech` e `blocks` com `null` são 400 (L-24).
 * A estrutura (um fundo, um bloco de cada tipo, ids, `z`) é de `spot-compose-structure.ts`.
 */
export class SpotComposeDescriptorDto {
  @IsIn([SPOT_COMPOSE_SCHEMA_VERSION]) schemaVersion: number;
  @IsIn(SPOT_PIECE_FORMATS) format: SpotPieceFormat;
  @IsOptional() @IsUUID() clientId?: string | null;
  @IsOptional() @IsIn(SPOT_COMPOSE_ARRANGEMENTS) arrangement?: SpotComposeArrangement | null;
  @IsObject() @ValidateNested() @Type(() => SpotComposeSpeechDto) speech: SpotComposeSpeechDto;
  @ValidateIfDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => SpotComposeHighlightDto)
  highlight?: SpotComposeHighlightDto;

  @IsArray()
  @ArrayMaxSize(SPOT_COMPOSE_SHAPE_MAX.blocks)
  @ValidateNested({ each: true })
  @Type(() => SpotComposeBlockBaseDto, {
    keepDiscriminatorProperty: true,
    discriminator: {
      property: 'type',
      subTypes: [
        { value: SpotComposeBackgroundBlockDto, name: 'background' },
        { value: SpotComposeHeaderBlockDto, name: 'header' },
        { value: SpotComposeOffersBlockDto, name: 'offers' },
        { value: SpotComposeFooterBlockDto, name: 'footer' },
        { value: SpotComposeCharacterBlockDto, name: 'character' },
      ],
    },
  })
  blocks: SpotComposeBlockDto[];
}
