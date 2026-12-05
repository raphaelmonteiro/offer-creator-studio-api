import { BadRequestException } from '@nestjs/common';
import { parseComposeVideoRequest } from './spot-compose-video-body';

const HASH = 'a1'.repeat(32);
const ART = Buffer.from('png');
const files = (over: Record<string, Array<{ buffer: Buffer }>> = {}) => ({
  art: [{ buffer: ART }],
  ...over,
});
const body = (over: Record<string, unknown> = {}) => ({
  expectedRevision: '7',
  descriptorHash: HASH,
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

describe('parseComposeVideoRequest: a forma do corpo multipart da criação do vídeo', () => {
  it('arte, revisão em texto e hash: devolve os arquivos, a revisão como número e o hash', () => {
    expect(parseComposeVideoRequest(body(), files())).toEqual({
      art: ART,
      foreground: null,
      expectedRevision: 7,
      descriptorHash: HASH,
    });
  });

  it('o plano da frente, quando vem, é devolvido', () => {
    const front = Buffer.from('frente');

    const request = parseComposeVideoRequest(body(), files({ foreground: [{ buffer: front }] }));

    expect(request.foreground).toBe(front);
  });

  it('revisão como número, com espaços e hash em maiúsculas: aceita e normaliza (hash em minúsculas)', () => {
    expect(
      parseComposeVideoRequest(
        body({ expectedRevision: 12, descriptorHash: ` ${HASH.toUpperCase()} ` }),
        files(),
      ),
    ).toMatchObject({ expectedRevision: 12, descriptorHash: HASH });
    expect(
      parseComposeVideoRequest(body({ expectedRevision: ' 3 ' }), files()).expectedRevision,
    ).toBe(3);
  });

  it.each([undefined, null, {}])(
    'o corpo %p, o que o pipe global deixaria passar: as três falhas, de uma vez',
    (value) => {
      expect(problemsOf(() => parseComposeVideoRequest(value, undefined))).toEqual([
        'art must be a PNG file',
        'expectedRevision must be an integer number >= 1',
        'descriptorHash must be 64 hexadecimal characters',
      ]);
    },
  );

  it('sem o campo art (ou com a lista vazia): recusa só a arte', () => {
    expect(problemsOf(() => parseComposeVideoRequest(body(), {}))).toEqual([
      'art must be a PNG file',
    ]);
    expect(problemsOf(() => parseComposeVideoRequest(body(), { art: [] }))).toEqual([
      'art must be a PNG file',
    ]);
  });

  it.each([
    undefined,
    null,
    '',
    'abc',
    '1.5',
    '0',
    '-1',
    '7a',
    7.5,
    0,
    1e10,
    '1234567890',
    [7],
    {},
  ])('expectedRevision %p não é inteiro de 1 em diante: recusa só a revisão', (value) => {
    expect(
      problemsOf(() => parseComposeVideoRequest(body({ expectedRevision: value }), files())),
    ).toEqual(['expectedRevision must be an integer number >= 1']);
  });

  it.each([undefined, null, '', 'a1'.repeat(31), `${HASH}a`, 'g'.repeat(64), 123, [HASH]])(
    'descriptorHash %p não tem 64 hexadecimais: recusa só o hash',
    (value) => {
      expect(
        problemsOf(() => parseComposeVideoRequest(body({ descriptorHash: value }), files())),
      ).toEqual(['descriptorHash must be 64 hexadecimal characters']);
    },
  );
});
