import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsUUID,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  SPOT_COMPOSE_EDGES,
  SPOT_COMPOSE_FRAMINGS,
  SpotComposeEdge,
  SpotComposeFraming,
} from '../domain/spot-compose-descriptor';
import { SpotComposeBlockBaseDto } from './spot-compose-block-base.dto';

/** Onde a linha do corte encosta: na borda da peça ou na de um bloco (o bloco existir é checagem de estrutura). */
export class SpotComposeTouchesDto {
  @IsIn(['piece_edge', 'block_edge']) kind: 'piece_edge' | 'block_edge';
  @IsIn(SPOT_COMPOSE_EDGES) edge: SpotComposeEdge;
  @ValidateIf((o: SpotComposeTouchesDto) => o.kind === 'block_edge') @IsUUID() blockId?: string;
}

/** Corte do personagem: `ratio` de 0 a 1 e `touches`; `null` e ausente valem como "sem valor". */
export class SpotComposeCutDto {
  @IsOptional() @IsNumber() @Min(0) @Max(1) ratio?: number | null;
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => SpotComposeTouchesDto)
  touches?: SpotComposeTouchesDto | null;
}

/** Personagem: kit, versão da ficha fixada (aprovada ou substituída, a regra é do salvamento), enquadramento e corte. */
export class SpotComposeCharacterBlockDto extends SpotComposeBlockBaseDto {
  declare type: 'character';
  @IsUUID() kitId: string;
  @IsInt() @Min(1) bibleVersion: number;
  @IsIn(SPOT_COMPOSE_FRAMINGS) framing: SpotComposeFraming;
  @IsObject() @ValidateNested() @Type(() => SpotComposeCutDto) cut: SpotComposeCutDto;
}
