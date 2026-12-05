import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomUUID } from 'crypto';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import * as sharp from 'sharp';
import type { EntityManager } from 'typeorm';
import { AnimationAsset } from '../../../../shared/media-assets/animation-asset.entity';
import { McStorageService } from '../../services/mc-storage.service';
import { SpotBackgroundFilesService } from './spot-background-files.service';
import {
  SpotComposedArtAssetsService,
  SpotComposedArtOrigin,
} from './spot-composed-art-assets.service';
import { backPlane, frontPlane } from './spot-composed-art.testutil';

const USER = randomUUID();
const ORIGIN: SpotComposedArtOrigin = {
  userId: USER,
  draftId: randomUUID(),
  format: '9:16',
  descriptorHash: 'a'.repeat(64),
};
const sha = (file: Buffer) => createHash('sha256').update(file).digest('hex');

describe('SpotComposedArtAssetsService', () => {
  let dir: string;
  let storage: McStorageService;
  let service: SpotComposedArtAssetsService;
  const present = (url: string) =>
    fs.access(storage.absoluteFromUrl(url)).then(
      () => true,
      () => false,
    );

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'spot-composed-art-'));
    storage = new McStorageService(new ConfigService({ UPLOAD_DEST: dir }));
    service = new SpotComposedArtAssetsService(storage, new SpotBackgroundFilesService(storage));
  });
  afterEach(() => fs.rm(dir, { recursive: true, force: true }));

  it('com plano da frente grava os três arquivos: o de trás, o da frente e o achatado, cada um com o sha-256 dele', async () => {
    const art = await backPlane('9:16');
    const foreground = await frontPlane('9:16', [
      { x: 100, y: 400, w: 50, h: 50, color: '#FFFFFF' },
    ]);

    const stored = await service.write(USER, { art, foreground });

    expect([stored.back.plane, stored.front.plane, stored.flat.plane]).toEqual([
      'back',
      'front',
      'flat',
    ]);
    expect(new Set([stored.back.assetId, stored.front.assetId, stored.flat.assetId]).size).toBe(3);
    for (const plane of [stored.back, stored.front, stored.flat]) {
      expect(plane.url).toBe(
        `/uploads/commercials/art/${USER}/compose-${plane.plane}-${plane.assetId}.png`,
      );
      const onDisk = await fs.readFile(storage.absoluteFromUrl(plane.url));
      expect(plane.hash).toBe(sha(onDisk));
      expect(plane.bytes).toBe(onDisk.length);
    }
    expect(stored.back.hash).toBe(sha(art));
    expect(stored.front.hash).toBe(sha(foreground));
    const flat = await sharp(storage.absoluteFromUrl(stored.flat.url))
      .ensureAlpha()
      .raw()
      .toBuffer();
    const at = (y: number, x: number) => [
      ...flat.subarray((y * 1080 + x) * 4, (y * 1080 + x) * 4 + 4),
    ];
    expect(at(420, 120)).toEqual([255, 255, 255, 255]);
    expect(at(10, 10)).toEqual([14, 122, 59, 255]);
  });

  it('sem plano da frente grava só o de trás, que é também a arte achatada', async () => {
    const stored = await service.write(USER, { art: await backPlane('9:16'), foreground: null });

    expect(stored.front).toBeNull();
    expect(stored.flat).toBe(stored.back);
    expect(await fs.readdir(path.join(dir, 'commercials', 'art', USER))).toHaveLength(1);
  });

  it('register insere uma linha video_art imported por plano, com o id, o hash e o tamanho do arquivo', async () => {
    const insert = jest.fn().mockResolvedValue(undefined);
    const manager = { insert } as unknown as EntityManager;
    const stored = await service.write(USER, {
      art: await backPlane('9:16'),
      foreground: await frontPlane('9:16', [{ x: 0, y: 500, w: 20, h: 20, color: '#FFFFFF' }]),
    });

    await service.register(manager, ORIGIN, stored);

    expect(insert).toHaveBeenCalledTimes(1);
    const [entity, rows] = insert.mock.calls[0];
    expect(entity).toBe(AnimationAsset);
    expect(rows).toEqual(
      [stored.back, stored.front, stored.flat].map((plane) =>
        expect.objectContaining({
          id: plane.assetId,
          userId: USER,
          kind: 'video_art',
          status: 'ready',
          origin: 'imported',
          fileUrl: plane.url,
          mimeType: 'image/png',
          width: 1080,
          height: 1920,
          fileSize: String(plane.bytes),
          contentHash: plane.hash,
          hasAlpha: plane.plane === 'front',
          metadata: {
            aspectRatio: '9:16',
            composedPlane: plane.plane,
            composedDraftId: ORIGIN.draftId,
            composedDescriptorHash: ORIGIN.descriptorHash,
          },
        }),
      ),
    );
  });

  it('register sem plano da frente insere uma linha só, e o 4:5 grava 1080 × 1350', async () => {
    const insert = jest.fn().mockResolvedValue(undefined);
    const stored = await service.write(USER, { art: await backPlane('4:5'), foreground: null });

    await service.register(
      { insert } as unknown as EntityManager,
      { ...ORIGIN, format: '4:5' },
      stored,
    );

    const [, rows] = insert.mock.calls[0];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: stored.back.assetId,
      width: 1080,
      height: 1350,
      hasAlpha: false,
    });
  });

  it('register com backMetadata põe esse metadado só na linha do plano de trás e sem ele a linha não leva a chave', async () => {
    const insert = jest.fn().mockResolvedValue(undefined);
    const stored = await service.write(USER, {
      art: await backPlane('9:16'),
      foreground: await frontPlane('9:16', [{ x: 0, y: 500, w: 20, h: 20, color: '#FFFFFF' }]),
    });

    await service.register(
      { insert } as unknown as EntityManager,
      { ...ORIGIN, backMetadata: { composedUpload: { spotId: 's1' } } },
      stored,
    );

    const [, rows] = insert.mock.calls[0];
    const metadataOf = (plane: string) =>
      rows.find(
        (row: { metadata: { composedPlane: string } }) => row.metadata.composedPlane === plane,
      ).metadata;
    expect(metadataOf('back')).toMatchObject({
      composedPlane: 'back',
      composedDraftId: ORIGIN.draftId,
      composedUpload: { spotId: 's1' },
    });
    expect(metadataOf('front')).not.toHaveProperty('composedUpload');
    expect(metadataOf('flat')).not.toHaveProperty('composedUpload');
  });

  it('discard apaga os arquivos da criação e chamar de novo não é erro', async () => {
    const stored = await service.write(USER, {
      art: await backPlane('9:16'),
      foreground: await frontPlane('9:16', [{ x: 0, y: 500, w: 20, h: 20, color: '#FFFFFF' }]),
    });

    await service.discard(stored);
    await service.discard(stored);

    for (const plane of [stored.back, stored.front, stored.flat])
      expect(await present(plane.url)).toBe(false);
  });

  it('discardQuietly apaga os arquivos e, sem arquivos (null), não faz nada', async () => {
    const stored = await service.write(USER, { art: await backPlane('9:16'), foreground: null });
    const remove = jest.spyOn(SpotBackgroundFilesService.prototype, 'remove');

    await service.discardQuietly(null);
    expect(remove).not.toHaveBeenCalled();

    await service.discardQuietly(stored);
    expect(await present(stored.back.url)).toBe(false);
    remove.mockRestore();
  });

  it('discardQuietly com falha ao apagar não lança: a falha só vai para o log', async () => {
    const stored = await service.write(USER, { art: await backPlane('9:16'), foreground: null });
    const remove = jest
      .spyOn(SpotBackgroundFilesService.prototype, 'remove')
      .mockRejectedValueOnce(new Error('disco fora'));
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    await expect(service.discardQuietly(stored)).resolves.toBeUndefined();

    expect(warn).toHaveBeenCalledWith('Arquivos da arte não apagados: disco fora');
    remove.mockRestore();
    warn.mockRestore();
  });

  it('duas criações com a mesma arte não dividem arquivo: apagar uma deixa a outra', async () => {
    const art = await backPlane('9:16');
    const first = await service.write(USER, { art, foreground: null });
    const second = await service.write(USER, { art, foreground: null });

    await service.discard(first);

    expect(first.back.url).not.toBe(second.back.url);
    expect(await present(second.back.url)).toBe(true);
  });

  it('falha ao gravar o terceiro arquivo: os dois primeiros são apagados e o erro segue', async () => {
    const save = jest.spyOn(storage, 'saveFile');
    save.mockImplementationOnce((relDir, name, data) =>
      McStorageService.prototype.saveFile.call(storage, relDir, name, data),
    );
    save.mockImplementationOnce((relDir, name, data) =>
      McStorageService.prototype.saveFile.call(storage, relDir, name, data),
    );
    save.mockRejectedValueOnce(new Error('disco cheio'));

    await expect(
      service.write(USER, {
        art: await backPlane('9:16'),
        foreground: await frontPlane('9:16', [{ x: 0, y: 500, w: 20, h: 20, color: '#FFFFFF' }]),
      }),
    ).rejects.toThrow('disco cheio');

    expect(await fs.readdir(path.join(dir, 'commercials', 'art', USER))).toEqual([]);
  });
});
