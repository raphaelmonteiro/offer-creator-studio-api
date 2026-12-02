import { IsInt, Min } from 'class-validator';

/** Corpo dos comandos do spot que só carregam a revisão lida pelo cliente (409 se mudou). */
export class SpotRevisionDto {
  @IsInt() @Min(1) expectedRevision: number;
}
