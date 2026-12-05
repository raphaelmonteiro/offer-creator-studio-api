import { HttpException } from '@nestjs/common';
import { composeBlock, composeDescriptorFixture } from '../domain/spot-compose-descriptor.testutil';
import { composeErrorToHttp } from '../domain/spot-compose-errors';
import { checkComposedArt } from './spot-composed-art-check';
import { backPlane, composedPng, frontPlane } from './spot-composed-art.testutil';
import { SPOT_COMPOSED_ART_MAX_BYTES } from './spot-composed-art-png';
import * as sharp from 'sharp';

const as45 = () => ({ ...composeDescriptorFixture(), format: '4:5' as const });

/** A recusa HTTP de uma conferência que deve falhar: status e corpo. */
async function refusal(check: Promise<void>): Promise<{ status: number; body: unknown }> {
  try {
    await check;
  } catch (err) {
    const http = composeErrorToHttp(err) as HttpException;
    return { status: http.getStatus(), body: http.getResponse() };
  }
  throw new Error('a conferência deveria recusar');
}

const invalid = (message: string) => ({
  status: 400,
  body: { code: 'SPOT_COMPOSE_ART_INVALID', message },
});

describe('checkComposedArt: a forma dos arquivos (400 SPOT_COMPOSE_ART_INVALID)', () => {
  it('a arte certa do 9:16 passa, e a do 4:5 também', async () => {
    await expect(
      checkComposedArt(composeDescriptorFixture(), {
        art: await backPlane('9:16'),
        foreground: null,
      }),
    ).resolves.toBeUndefined();
    await expect(
      checkComposedArt(as45(), { art: await backPlane('4:5'), foreground: null }),
    ).resolves.toBeUndefined();
  });

  it('descritor 4:5 com arte de 1080 × 1080: a mensagem diz o formato e as duas medidas', async () => {
    const art = await composedPng('4:5', { color: '#0E7A3B' }, [], { width: 1080, height: 1080 });
    expect(await refusal(checkComposedArt(as45(), { art, foreground: null }))).toEqual(
      invalid('A arte precisa ter 1080 × 1350 px, como o formato 4:5. Chegou com 1080 × 1080 px.'),
    );
  });

  it('descritor 9:16 com a arte do 4:5: pede 1080 × 1920 e diz 1080 × 1350; a largura errada também reprova', async () => {
    const art = await backPlane('4:5');
    expect(
      await refusal(checkComposedArt(composeDescriptorFixture(), { art, foreground: null })),
    ).toEqual(
      invalid('A arte precisa ter 1080 × 1920 px, como o formato 9:16. Chegou com 1080 × 1350 px.'),
    );
    const narrow = await composedPng('9:16', { color: '#0E7A3B' }, [], {
      width: 1079,
      height: 1920,
    });
    expect(
      await refusal(
        checkComposedArt(composeDescriptorFixture(), { art: narrow, foreground: null }),
      ),
    ).toEqual(
      invalid('A arte precisa ter 1080 × 1920 px, como o formato 9:16. Chegou com 1079 × 1920 px.'),
    );
  });

  it('JPEG, lixo e arquivo vazio: "A arte precisa ser uma imagem PNG."', async () => {
    const jpeg = await sharp({
      create: { width: 1080, height: 1920, channels: 3, background: '#0E7A3B' },
    })
      .jpeg()
      .toBuffer();
    for (const art of [jpeg, Buffer.from('isto não é uma imagem'), Buffer.alloc(0)]) {
      expect(
        await refusal(checkComposedArt(composeDescriptorFixture(), { art, foreground: null })),
      ).toEqual(invalid('A arte precisa ser uma imagem PNG.'));
    }
  });

  it('arquivo de 15 MB mais 1 byte: "A arte passou de 15 MB." antes de olhar o formato; 15 MB exatos seguem para a conferência', async () => {
    const big = Buffer.alloc(SPOT_COMPOSED_ART_MAX_BYTES + 1);
    expect(
      await refusal(checkComposedArt(composeDescriptorFixture(), { art: big, foreground: null })),
    ).toEqual(invalid('A arte passou de 15 MB.'));
    const exact = Buffer.alloc(SPOT_COMPOSED_ART_MAX_BYTES);
    expect(
      await refusal(checkComposedArt(composeDescriptorFixture(), { art: exact, foreground: null })),
    ).toEqual(invalid('A arte precisa ser uma imagem PNG.'));
  });

  it('o plano da frente passa pelas mesmas três conferências de forma', async () => {
    const descriptor = composeDescriptorFixture();
    composeBlock(descriptor, 'character').z = 1.5;
    const art = await backPlane('9:16');
    const wrongSize = await frontPlane('4:5');
    expect(await refusal(checkComposedArt(descriptor, { art, foreground: wrongSize }))).toEqual(
      invalid('A arte precisa ter 1080 × 1920 px, como o formato 9:16. Chegou com 1080 × 1350 px.'),
    );
    expect(
      await refusal(checkComposedArt(descriptor, { art, foreground: Buffer.from('x') })),
    ).toEqual(invalid('A arte precisa ser uma imagem PNG.'));
  });

  it('a forma vem antes da coerência: arte de trás com o tamanho errado e transparente é 400, não 422', async () => {
    const art = await composedPng('9:16', { color: '#0E7A3B', alpha: 0.5 }, [], {
      width: 540,
      height: 960,
    });
    expect(
      (await refusal(checkComposedArt(composeDescriptorFixture(), { art, foreground: null })))
        .status,
    ).toBe(400);
  });
});
