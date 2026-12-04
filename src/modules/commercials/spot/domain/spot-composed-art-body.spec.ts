import { BadRequestException } from '@nestjs/common';
import { parseComposedArtRequest } from './spot-composed-art-body';

const ART = Buffer.from('png');
const DESCRIPTOR = { schemaVersion: 1, blocks: [] };
const files = (over: Record<string, Array<{ buffer: Buffer }>> = {}) => ({
  art: [{ buffer: ART }],
  ...over,
});
const body = (over: Record<string, unknown> = {}) => ({
  descriptor: JSON.stringify(DESCRIPTOR),
  ...over,
});

function problemsOf(call: () => unknown): string[] {
  try {
    call();
  } catch (err) {
    expect(err).toBeInstanceOf(BadRequestException);
    return (err as BadRequestException).getResponse()['message'];
  }
  throw new Error('a forma deveria ser recusada');
}

describe('parseComposedArtRequest: a forma do corpo multipart da arte recapturada', () => {
  it('arte e descritor em texto JSON: devolve o arquivo e o descritor como objeto', () => {
    expect(parseComposedArtRequest(body(), files())).toEqual({
      art: ART,
      foreground: null,
      descriptor: DESCRIPTOR,
    });
  });

  it('o plano da frente, quando vem, é devolvido', () => {
    const front = Buffer.from('frente');

    expect(
      parseComposedArtRequest(body(), files({ foreground: [{ buffer: front }] })).foreground,
    ).toBe(front);
  });

  it('sem corpo e sem arquivo (o pipe global deixa passar o `{}`): as duas mensagens', () => {
    expect(problemsOf(() => parseComposedArtRequest({}, undefined))).toEqual([
      'art must be a PNG file',
      'descriptor must be a JSON object',
    ]);
    expect(problemsOf(() => parseComposedArtRequest(undefined, undefined))).toHaveLength(2);
  });

  it('sem a arte: só a mensagem da arte', () => {
    expect(problemsOf(() => parseComposedArtRequest(body(), {}))).toEqual([
      'art must be a PNG file',
    ]);
  });

  it.each([
    ['ausente', undefined],
    ['null', null],
    ['vazio', ''],
    ['só espaços', '   '],
    ['texto que não é JSON', '{descriptor'],
    ['lista', '[]'],
    ['JSON null', 'null'],
    ['número', '7'],
    ['texto JSON', '"abc"'],
    ['objeto (e não texto)', { schemaVersion: 1 }],
  ])('descriptor %s: 400 só com a mensagem do descritor', (_name, descriptor) => {
    expect(problemsOf(() => parseComposedArtRequest(body({ descriptor }), files()))).toEqual([
      'descriptor must be a JSON object',
    ]);
  });
});
