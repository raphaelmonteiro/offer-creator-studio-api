import { HttpException } from '@nestjs/common';
import * as sharp from 'sharp';
import { THUMBNAIL_MAX_BYTES } from '../domain/flyer-pro-thumbnail.rules';
import {
  imageOf,
  MIME_OF,
  ThumbnailFormat,
  uploaded,
} from '../testing/flyer-pro-thumbnail.fixture';
import { encodeThumbnail } from './flyer-pro-thumbnail-encode';

/** Os campos da recusa 422: o `code` e a mensagem em pt-BR. */
async function refusalOf(promise: Promise<unknown>) {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(HttpException);
  const exception = error as HttpException;
  expect(exception.getStatus()).toBe(422);
  return exception.getResponse() as { code: string; message: string };
}

const encodeOf = async (format: ThumbnailFormat, width: number, height: number, alpha = 1) =>
  encodeThumbnail(uploaded(await imageOf(format, width, height, alpha), MIME_OF[format]));

describe('encodeThumbnail', () => {
  it.each<ThumbnailFormat>(['jpeg', 'png', 'webp'])(
    '%s de 1280x1600 sai JPEG de 640x800',
    async (format) => {
      const meta = await sharp(await encodeOf(format, 1280, 1600)).metadata();

      expect(meta).toMatchObject({ format: 'jpeg', width: 640, height: 800 });
    },
  );

  it('imagem mais estreita que 640 px não é aumentada', async () => {
    const meta = await sharp(await encodeOf('png', 300, 400)).metadata();

    expect(meta).toMatchObject({ format: 'jpeg', width: 300, height: 400 });
  });

  it('a transparência do PNG sai sobre o branco, não sobre o preto', async () => {
    const { data } = await sharp(await encodeOf('png', 64, 64, 0))
      .raw()
      .toBuffer({ resolveWithObject: true });

    expect([...data.subarray(0, 3)].every((channel) => channel >= 250)).toBe(true);
  });

  it('sem arquivo ou com arquivo vazio: 422 FLYER_PRO_THUMBNAIL_INVALID', async () => {
    const none = await refusalOf(encodeThumbnail(undefined));
    const empty = await refusalOf(encodeThumbnail(uploaded(Buffer.alloc(0), 'image/png')));

    expect(none).toEqual({
      code: 'FLYER_PRO_THUMBNAIL_INVALID',
      message: 'Envie um arquivo de imagem.',
    });
    expect(empty.code).toBe('FLYER_PRO_THUMBNAIL_INVALID');
  });

  it('mais de 2 MB é recusado pelo tamanho; exatamente 2 MB passa do tamanho e cai na leitura da imagem', async () => {
    const over = await refusalOf(
      encodeThumbnail(uploaded(Buffer.alloc(THUMBNAIL_MAX_BYTES + 1), 'image/png')),
    );
    const exact = await refusalOf(
      encodeThumbnail(uploaded(Buffer.alloc(THUMBNAIL_MAX_BYTES), 'image/png')),
    );

    expect(over).toEqual({
      code: 'FLYER_PRO_THUMBNAIL_INVALID',
      message: 'A miniatura passa de 2 MB.',
    });
    expect(exact.message).toBe('Não foi possível ler a imagem da miniatura.');
  });

  it('tipo do cabeçalho fora de JPEG, PNG e WebP é recusado, mesmo com a imagem boa', async () => {
    const refusal = await refusalOf(
      encodeThumbnail(uploaded(await imageOf('png', 40, 40), 'image/gif')),
    );

    expect(refusal).toEqual({
      code: 'FLYER_PRO_THUMBNAIL_INVALID',
      message: 'A miniatura precisa ser JPEG, PNG ou WebP.',
    });
  });

  it('o conteúdo manda: um GIF com cabeçalho image/png é recusado', async () => {
    const gif = await sharp({
      create: { width: 8, height: 8, channels: 3, background: '#ff0000' },
    })
      .gif()
      .toBuffer();

    const refusal = await refusalOf(encodeThumbnail(uploaded(gif, 'image/png')));

    expect(refusal.message).toBe('A miniatura precisa ser JPEG, PNG ou WebP.');
  });

  it('bytes que não são imagem, com cabeçalho image/jpeg: 422 de imagem ilegível', async () => {
    const refusal = await refusalOf(
      encodeThumbnail(uploaded(Buffer.from('isto não é uma imagem'), 'image/jpeg')),
    );

    expect(refusal.message).toBe('Não foi possível ler a imagem da miniatura.');
  });

  it('imagem cortada no meio (cabeçalho bom, corpo faltando): 422 e não 500', async () => {
    const whole = await imageOf('png', 800, 800);

    const refusal = await refusalOf(
      encodeThumbnail(uploaded(whole.subarray(0, Math.floor(whole.length / 2)), 'image/png')),
    );

    expect(refusal.code).toBe('FLYER_PRO_THUMBNAIL_INVALID');
  });
});
