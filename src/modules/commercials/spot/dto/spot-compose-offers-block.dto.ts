import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  Equals,
  IsArray,
  IsBoolean,
  IsIn,
  IsObject,
  Matches,
  ValidateNested,
} from 'class-validator';
import {
  SPOT_COMPOSE_CARD_MODELS,
  SPOT_COMPOSE_CORNERS,
  SpotComposeCardModel,
  SpotComposeCorners,
} from '../domain/spot-compose-descriptor';
import { SPOT_COMPOSE_HEX_PATTERN, SPOT_COMPOSE_SHAPE_MAX } from '../domain/spot-compose-limits';
import { ValidateIfDefined } from '../../../../common/decorators/validate-if-defined.decorator';
import { SpotComposeBlockBaseDto } from './spot-compose-block-base.dto';
import { SpotComposeCardDto } from './spot-compose-card.dto';
import { SpotComposeCardAdjustDto } from './spot-compose-card-adjust.dto';
import { SpotComposeClientCardDto } from './spot-compose-client-card.dto';

const HEX = { message: '$property deve ser uma cor #RRGGBB.' };

/** Painel atrás dos cards. */
export class SpotComposePanelDto {
  @IsBoolean() enabled: boolean;
  @Matches(SPOT_COMPOSE_HEX_PATTERN, HEX) color: string;
  @IsIn(SPOT_COMPOSE_CORNERS) corners: SpotComposeCorners;
}

/** Estilo dos cards: o modelo, as três cores e os três interruptores. */
export class SpotComposeOffersStyleDto {
  @IsIn(SPOT_COMPOSE_CARD_MODELS) model: SpotComposeCardModel;
  @Matches(SPOT_COMPOSE_HEX_PATTERN, HEX) cardBg: string;
  /** Card sem fundo: `cardBg` fica guardada para quando o operador desligar. */
  @ValidateIfDefined() @Equals(true) cardTransparent?: true;
  @Matches(SPOT_COMPOSE_HEX_PATTERN, HEX) sealBg: string;
  @Matches(SPOT_COMPOSE_HEX_PATTERN, HEX) priceColor: string;
  @IsBoolean() showOriginalPrice: boolean;
  @IsBoolean() showUnit: boolean;
  @IsBoolean() showBadge: boolean;
  /** Ajuste manual de todos os cards; ausente é o arranjo do modelo. */
  @ValidateIfDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => SpotComposeCardAdjustDto)
  layout?: SpotComposeCardAdjustDto;
  /** Cópia do card do cliente escolhido; ausente é "sem card do cliente" e `null` é 400 (change 64). */
  @ValidateIfDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => SpotComposeClientCardDto)
  clientCard?: SpotComposeClientCardDto;
}

/** Ofertas: até 50 cards na forma; passar de `cardsMax` é pendência, não erro (D-29). */
export class SpotComposeOffersBlockDto extends SpotComposeBlockBaseDto {
  declare type: 'offers';
  @IsObject() @ValidateNested() @Type(() => SpotComposePanelDto) panel: SpotComposePanelDto;
  @IsObject()
  @ValidateNested()
  @Type(() => SpotComposeOffersStyleDto)
  style: SpotComposeOffersStyleDto;
  @IsArray()
  @ArrayMaxSize(SPOT_COMPOSE_SHAPE_MAX.cards)
  @ValidateNested({ each: true })
  @Type(() => SpotComposeCardDto)
  cards: SpotComposeCardDto[];
}
