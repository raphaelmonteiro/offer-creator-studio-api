import { Type } from 'class-transformer';
import { Equals, IsNumber, IsObject, Max, Min, ValidateNested } from 'class-validator';
import { ValidateIfDefined } from '../../../../common/decorators/validate-if-defined.decorator';

/** Posições em fração do card; a folga para fora cobre o canto de uma peça grande encostada na borda. */
const POS = { min: -1, max: 1 };

class SpotComposePointDto {
  @IsNumber() @Min(POS.min) @Max(POS.max) x: number;
  @IsNumber() @Min(POS.min) @Max(POS.max) y: number;
}

/** Selo do preço: o canto superior esquerdo e a escala sobre o tamanho do modelo. */
class SpotComposeBadgeAdjustDto extends SpotComposePointDto {
  @ValidateIfDefined() @IsNumber() @Min(0.5) @Max(1.5) s?: number;
}

/** Nome: o canto superior esquerdo, a largura em fração do card e a escala da letra. */
class SpotComposeNameAdjustDto extends SpotComposePointDto {
  @ValidateIfDefined() @IsNumber() @Min(0) @Max(1) w?: number;
  @ValidateIfDefined() @IsNumber() @Min(1) @Max(5) s?: number;
}

/** Deslocamento da foto; `loose` marca a que foi arrastada para fora da área dela. */
class SpotComposePanDto extends SpotComposePointDto {
  @ValidateIfDefined() @Equals(true) loose?: true;
}

/** Foto: o zoom e o deslocamento em fração do card. */
class SpotComposePhotoAdjustDto {
  @ValidateIfDefined() @IsNumber() @Min(1) @Max(2) zoom?: number;

  @ValidateIfDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => SpotComposePanDto)
  pan?: SpotComposePanDto;
}

/** Ajuste manual das peças do card (o formato do arranjo à mão do Encarte Pro). Peça ausente segue o modelo. */
export class SpotComposeCardAdjustDto {
  @ValidateIfDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => SpotComposeBadgeAdjustDto)
  badge?: SpotComposeBadgeAdjustDto;

  @ValidateIfDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => SpotComposeNameAdjustDto)
  name?: SpotComposeNameAdjustDto;

  @ValidateIfDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => SpotComposePhotoAdjustDto)
  photo?: SpotComposePhotoAdjustDto;
}
