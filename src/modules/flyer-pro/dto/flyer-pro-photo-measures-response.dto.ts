import { ApiProperty } from '@nestjs/swagger';

/** A forma `PhotoMeasure` do contrato, para a documentação da API. */
export class PhotoMeasureDto {
  @ApiProperty({ format: 'uuid', description: 'A foto medida' })
  galleryImageId: string;

  @ApiProperty({
    description:
      'A caixa do produto `{ x, y, w, h }` em frações do arquivo já em pé, com até 4 casas; em foto de cena, o arquivo inteiro',
    example: { x: 0.292, y: 0.188, w: 0.416, h: 0.624 },
  })
  box: { x: number; y: number; w: number; h: number };

  @ApiProperty({ enum: ['transparent', 'plain', 'scene'] })
  background: string;

  @ApiProperty({
    nullable: true,
    description: '`{ value, unit }` com `unit` em g, ml, un ou m; nula sem quantidade na Galeria',
    example: { value: 350, unit: 'ml' },
  })
  quantity: { value: number; unit: string } | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'A embalagem da Galeria; nula sem ela ou com "desconhecido"',
  })
  packageType: string | null;
}

export class PhotoMeasureEntryDto {
  @ApiProperty({ format: 'uuid', description: 'O id como veio no pedido' })
  galleryImageId: string;

  @ApiProperty({ type: PhotoMeasureDto, nullable: true })
  measure: PhotoMeasureDto | null;

  @ApiProperty({
    type: String,
    enum: ['PHOTO_NOT_FOUND', 'PHOTO_UNREADABLE'],
    nullable: true,
    description: 'Por que a foto ficou sem medida; a falha não é guardada',
  })
  error: string | null;
}

export class PhotoMeasuresResponseDto {
  @ApiProperty({ type: [PhotoMeasureEntryDto], description: 'Na ordem do pedido' })
  items: PhotoMeasureEntryDto[];
}
