import { ArrayMaxSize, ArrayUnique, IsArray, IsIn, IsInt, IsUUID, Min } from 'class-validator';
import { SPOT_VETOES, SpotVeto } from '../domain/spot-review';

/** `PUT .../candidates/:cid/vetoes`: substitui o conjunto de vetos (`[]` limpa). Tipo desconhecido = 400. */
export class SpotVetoesDto {
  @IsArray()
  @ArrayMaxSize(SPOT_VETOES.length)
  @ArrayUnique()
  @IsIn(SPOT_VETOES, { each: true })
  vetoes: SpotVeto[];
}

/** `POST .../versions/:n/choose`. */
export class SpotChooseDto {
  @IsUUID() candidateId: string;
  @IsInt() @Min(1) expectedRevision: number;
}
