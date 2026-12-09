import { IsInt, IsNumber, Max, Min } from 'class-validator';
import { FitsCardWidth } from './spot-compose-placed-copy-fits.validator';

/**
 * Uma cópia solta da foto do card, em fração do card: `index` é o número da cópia menos um (de 0 a 5, e menor que
 * `count`, regra de `PlacedCopiesInOrder`), `x` e `y` o canto superior esquerdo, `w` a largura (de 10% do card até a
 * borda direita). A altura não é gravada: sai de `w` e da proporção da foto. O servidor não ajusta nenhum número.
 */
export class SpotComposePlacedCopyDto {
  @IsInt() @Min(0) @Max(5) index: number;
  @IsNumber() @Min(0) @Max(1) x: number;
  @IsNumber() @Min(0) @Max(1) y: number;
  @IsNumber() @Min(0.1) @Max(1) @FitsCardWidth() w: number;
}
