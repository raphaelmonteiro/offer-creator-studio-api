import { IsIn, IsNumber, IsUUID, Matches, Max, Min, ValidateIf } from 'class-validator';
import { SPOT_COMPOSE_CORNERS, SpotComposeCorners } from '../domain/spot-compose-descriptor';
import { SPOT_COMPOSE_HEX_PATTERN } from '../domain/spot-compose-limits';

const HEX = { message: '$property deve ser uma cor #RRGGBB.' };

/** Preenchimento do fundo: `solid` (`color`), `gradient` (`from`, `to`, `angleDeg`), `ai` (`imageId`) ou `image` (`imageId` da galeria e `color`). */
export class SpotComposeFillDto {
  @IsIn(['solid', 'gradient', 'ai', 'image']) kind: 'solid' | 'gradient' | 'ai' | 'image';

  @ValidateIf((o: SpotComposeFillDto) => o.kind === 'solid' || o.kind === 'image')
  @Matches(SPOT_COMPOSE_HEX_PATTERN, HEX)
  color?: string;

  @ValidateIf((o: SpotComposeFillDto) => o.kind === 'gradient')
  @Matches(SPOT_COMPOSE_HEX_PATTERN, HEX)
  from?: string;

  @ValidateIf((o: SpotComposeFillDto) => o.kind === 'gradient')
  @Matches(SPOT_COMPOSE_HEX_PATTERN, HEX)
  to?: string;

  @ValidateIf((o: SpotComposeFillDto) => o.kind === 'gradient')
  @IsNumber()
  @Min(0)
  @Max(360)
  angleDeg?: number;

  @ValidateIf((o: SpotComposeFillDto) => o.kind === 'ai' || o.kind === 'image')
  @IsUUID()
  imageId?: string;
}

/** Faixa do topo ou do rodapé: `none`, `solid` ou `gradient`, com os cantos quando há faixa. */
export class SpotComposeBandDto {
  @IsIn(['none', 'solid', 'gradient']) kind: 'none' | 'solid' | 'gradient';

  @ValidateIf((o: SpotComposeBandDto) => o.kind === 'solid')
  @Matches(SPOT_COMPOSE_HEX_PATTERN, HEX)
  color?: string;

  @ValidateIf((o: SpotComposeBandDto) => o.kind === 'gradient')
  @Matches(SPOT_COMPOSE_HEX_PATTERN, HEX)
  from?: string;

  @ValidateIf((o: SpotComposeBandDto) => o.kind === 'gradient')
  @Matches(SPOT_COMPOSE_HEX_PATTERN, HEX)
  to?: string;

  @ValidateIf((o: SpotComposeBandDto) => o.kind === 'gradient')
  @IsNumber()
  @Min(0)
  @Max(360)
  angleDeg?: number;

  @ValidateIf((o: SpotComposeBandDto) => o.kind !== 'none')
  @IsIn(SPOT_COMPOSE_CORNERS)
  corners?: SpotComposeCorners;
}
