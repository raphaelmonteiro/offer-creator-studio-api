import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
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
import { SpotComposeBlockBaseDto } from './spot-compose-block-base.dto';
import { SpotComposeCardDto } from './spot-compose-card.dto';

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
  @Matches(SPOT_COMPOSE_HEX_PATTERN, HEX) sealBg: string;
  @Matches(SPOT_COMPOSE_HEX_PATTERN, HEX) priceColor: string;
  @IsBoolean() showOriginalPrice: boolean;
  @IsBoolean() showUnit: boolean;
  @IsBoolean() showBadge: boolean;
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
