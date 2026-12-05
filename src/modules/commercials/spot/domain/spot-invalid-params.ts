import { HttpException, HttpStatus } from '@nestjs/common';

/** 400 `VALIDATION_ERROR` dos `params` de uma operação (ou do pedido de cotação) com a mensagem do campo. */
export function invalidParams(message: string): HttpException {
  return new HttpException({ code: 'VALIDATION_ERROR', message }, HttpStatus.BAD_REQUEST);
}
