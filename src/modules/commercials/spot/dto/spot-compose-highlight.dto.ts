import { IsBoolean } from 'class-validator';
import { ValidateIfDefined } from '../../../../common/decorators/validate-if-defined.decorator';

/** Os destaques do vídeo. Ausente é o padrão: `offers` ligado, `logo` desligado. */
export class SpotComposeHighlightDto {
  @ValidateIfDefined() @IsBoolean() offers?: boolean;
  @ValidateIfDefined() @IsBoolean() logo?: boolean;
}
