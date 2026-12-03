import { IsNumber, IsPositive } from 'class-validator';

/** `rect` da peça composta: números finitos, `w` e `h` > 0. O "dentro do quadro" é regra (422), não forma. */
export class SpotComposeRectDto {
  @IsNumber() x: number;
  @IsNumber() y: number;
  @IsNumber() @IsPositive() w: number;
  @IsNumber() @IsPositive() h: number;
}
