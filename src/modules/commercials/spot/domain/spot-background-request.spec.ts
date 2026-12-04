import { HttpException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { parseBackgroundRequest } from './spot-background-request';

const body = (over: Record<string, unknown> = {}) => ({
  requestKey: randomUUID(),
  format: '9:16',
  prompt: 'Raios de sol verdes, clima de feirão, sem nada escrito',
  ...over,
});

/** O campo que a recusa 400 aponta, ou falha se o corpo passa. */
function failedField(input: unknown): string {
  try {
    parseBackgroundRequest(input);
  } catch (err) {
    const response = (err as HttpException).getResponse() as {
      code: string;
      message: string;
      details: { field: string };
    };
    expect((err as HttpException).getStatus()).toBe(400);
    expect(response.code).toBe('SPOT_COMPOSE_BACKGROUND_REQUEST_INVALID');
    expect(response.message).toBe('Pedido de fundo inválido.');
    return response.details.field;
  }
  throw new Error('o corpo deveria ser recusado');
}

describe('parseBackgroundRequest', () => {
  it('aceita o corpo do contrato e apara as pontas da descrição', () => {
    const input = body({ format: '4:5', prompt: '  Tábuas de madeira clara  ' });
    expect(parseBackgroundRequest(input)).toEqual({
      requestKey: input.requestKey,
      format: '4:5',
      prompt: 'Tábuas de madeira clara',
    });
  });

  it('aceita 1 letra e 300 letras depois do trim', () => {
    expect(parseBackgroundRequest(body({ prompt: ' a ' })).prompt).toBe('a');
    expect(parseBackgroundRequest(body({ prompt: `  ${'a'.repeat(300)}  ` })).prompt).toHaveLength(
      300,
    );
  });

  it.each<[string, Record<string, unknown>, string]>([
    ['sem requestKey', { requestKey: undefined }, 'requestKey'],
    ['requestKey que não é uuid', { requestKey: 'abc' }, 'requestKey'],
    ['requestKey null', { requestKey: null }, 'requestKey'],
    ['format 1:1', { format: '1:1' }, 'format'],
    ['sem format', { format: undefined }, 'format'],
    ['format null', { format: null }, 'format'],
    ['prompt vazio', { prompt: '' }, 'prompt'],
    ['prompt só com espaços', { prompt: '   ' }, 'prompt'],
    ['prompt com 301 letras', { prompt: 'a'.repeat(301) }, 'prompt'],
    ['prompt null', { prompt: null }, 'prompt'],
    ['prompt número', { prompt: 7 }, 'prompt'],
    ['campo a mais', { extra: 1 }, 'extra'],
    ['model (o provedor nunca vem do corpo)', { model: 'gpt-image-2' }, 'model'],
  ])('%s é 400 com o campo', (_name, over, field) => {
    expect(failedField(body(over))).toBe(field);
  });

  it.each<[string, unknown]>([
    ['sem corpo', undefined],
    ['null', null],
    ['lista', []],
    ['texto', 'oi'],
  ])('corpo %s é 400 no campo body', (_name, input) => {
    expect(failedField(input)).toBe('body');
  });
});
