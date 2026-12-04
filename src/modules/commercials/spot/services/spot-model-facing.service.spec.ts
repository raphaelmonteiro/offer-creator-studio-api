import * as sharp from 'sharp';
import {
  facingDocument as doc,
  facingPixel as pixel,
  makeFacingArt as makeArt,
} from './spot-model-facing.testutil';
import { SpotModelFacingService } from './spot-model-facing.service';

describe('SpotModelFacingService', () => {
  const service = new SpotModelFacingService();

  it('over_art: o motor vê só o recorte da região (sem o bloco de preço), estendido à razão do motor', async () => {
    const result = await service.build({
      art: await makeArt(),
      document: doc(),
      aspectRatios: ['1:1', '4:3'],
    });
    const meta = await sharp(result.image).metadata();
    // região 200×200 → razão mais próxima 1:1: sem extensão
    expect([meta.width, meta.height]).toEqual([200, 200]);
    expect(result.aspectRatio).toBe('1:1');
    expect(await pixel(result.image, 50, 50)).toEqual([204, 0, 0]); // o personagem da arte, como está
    expect(await pixel(result.image, 150, 150)).toEqual([40, 90, 200]);
    expect(result.maskedBoxes).toEqual([]);
  });

  it('over_art estende com a cor mediana da borda, nunca com pixels da arte vizinha', async () => {
    const result = await service.build({
      art: await makeArt(),
      document: doc({ region: { x: 0, y: 0, w: 0.5, h: 0.2 } } as never),
      aspectRatios: ['1:1'],
    });
    const meta = await sharp(result.image).metadata();
    expect([meta.width, meta.height]).toEqual([200, 200]);
    expect(await pixel(result.image, 100, 195)).toEqual([40, 90, 200]);
  });

  it('full_frame: todo bloco coberto (+4 px) vira cor lisa e o resto é a arte inteira', async () => {
    const result = await service.build({
      art: await makeArt(),
      document: doc({ mode: 'full_frame' } as never),
      aspectRatios: null,
    });
    expect(result.maskedBoxes).toHaveLength(1);
    expect(result.aspectRatio).toBeNull();
    expect(await pixel(result.image, 250, 310)).toEqual([40, 90, 200]); // onde estava o preço branco
    expect(await pixel(result.image, 50, 50)).toEqual([204, 0, 0]);
    expect(await pixel(result.image, 5, 495)).toEqual([40, 90, 200]);
  });

  it('composite sem recorte do personagem é recusado (nada é improvisado)', async () => {
    await expect(
      service.build({
        art: await makeArt(),
        document: doc({ contextSource: 'composite' } as never),
        aspectRatios: null,
      }),
    ).rejects.toMatchObject({ code: 'SPOT_CHARACTER_CUTOUT_FAILED' });
  });
});
