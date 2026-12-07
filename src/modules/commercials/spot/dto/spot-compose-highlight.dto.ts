import { IsBoolean } from 'class-validator';
import { ValidateIfDefined } from '../../../../common/decorators/validate-if-defined.decorator';

/** Os destaques do vídeo que o operador desliga; `true` ou ausente é o padrão (destaca). */
export class SpotComposeHighlightDto {
  @ValidateIfDefined() @IsBoolean() offers?: boolean;
  @ValidateIfDefined() @IsBoolean() logo?: boolean;
}
