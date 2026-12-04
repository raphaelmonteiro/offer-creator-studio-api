import { NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'crypto';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import * as sharp from 'sharp';
import { AnimationAsset } from '../../../../shared/media-assets/animation-asset.entity';
import { seedKitArtPng } from '../../../../shared/testing/spot-compose-seed-kit-art.testutil';
import { assertBorder, keyBackground, readRaw } from '../../services/mc-body-tile-image';
import { McStorageService } from '../../services/mc-storage.service';
import { McCharacterKit } from '../../entities/mc-character-kit.entity';
import { SpotRuleError } from '../domain/spot-errors';
import { McCharacterBibleVersion } from '../entities/mc-character-bible-version.entity';
import { cutoutCacheKey, SPOT_CUTOUT_ALGO_VERSION } from './spot-character-cutout-cache';
import {
  figureBounds,
  isCutoutReady,
  SpotCharacterCutoutService,
} from './spot-character-cutout.service';

const USER = 'u1';
const KIT = 'kit-1';
const ASSETS = { plain: 'asset-plain', textured: 'asset-textured', nofile: 'asset-nofile' };

describe('SpotCharacterCutoutService', () => {
  jest.setTimeout(60_000);
  let dir: string;
  let storage: McStorageService;
  let bible: Partial<McCharacterBibleVersion>;
  let assetLookups: string[];

  const dataSource = {
    getRepository: (entity: unknown) => ({
      findOneBy: async (where: Record<string, unknown>) => {
        if (entity === AnimationAsset) {
          assetLookups.push(String(where.id));
          const id = String(where.id);
          if (id === ASSETS.nofile) return { id, fileUrl: '/uploads/nowhere.png' };
          return Object.values(ASSETS).includes(id)
            ? { id, fileUrl: `/uploads/seed/${id}.png` }
            : null;
        }
        if (entity === McCharacterKit) return where.id === KIT ? { id: KIT, userId: USER } : null;
        if (entity === McCharacterBibleVersion) {
          return where.kitId === KIT && where.version === bible.version ? bible : null;
        }
        throw new Error('entidade inesperada');
      },
    }),
  };
  const make = () => new SpotCharacterCutoutService(dataSource as never, storage);
  const cacheDir = () => path.join(dir, 'commercials', 'spot-cutouts');

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'spot-cutout-'));
    storage = new McStorageService(new ConfigService({ UPLOAD_DEST: dir }));
    await fs.mkdir(path.join(dir, 'seed'), { recursive: true });
    await fs.writeFile(path.join(dir, 'seed', `${ASSETS.plain}.png`), await seedKitArtPng('plain'));
    await fs.writeFile(
      path.join(dir, 'seed', `${ASSETS.textured}.png`),
      await seedKitArtPng('textured'),
    );
    bible = {
      id: 'b1',
      kitId: KIT,
      version: 3,
      status: 'approved',
      masterViewAssetId: ASSETS.plain,
    };
    assetLookups = [];
  });
  afterEach(() => fs.rm(dir, { recursive: true, force: true }));

  describe('build (o recorte de hoje, sem mudança)', () => {
    it('devolve o PNG rente à figura, byte a byte o mesmo da conta de antes', async () => {
      const raw = await readRaw(await seedKitArtPng('plain'));
      keyBackground(raw, await assertBorder(raw));
      const expected = await sharp(raw.data, {
        raw: { width: raw.width, height: raw.height, channels: 4 },
      })
        .extract(figureBounds(raw))
        .png()
        .toBuffer();
      expect((await make().build(ASSETS.plain)).equals(expected)).toBe(true);
    });

    it('fundo não liso: 422 SPOT_CHARACTER_CUTOUT_FAILED com o código da checagem da borda', async () => {
      await expect(make().build(ASSETS.textured)).rejects.toMatchObject({
        code: 'SPOT_CHARACTER_CUTOUT_FAILED',
        details: { reason: 'BODY_TILE_BORDER_NOT_UNIFORM' },
      });
    });

    it('vista mestre sem arquivo: erro terminal de entrada ausente, como antes', async () => {
      await expect(make().build(ASSETS.nofile)).rejects.toMatchObject({
        message: 'Arquivo da vista mestre do spot não encontrado',
      });
    });
  });

  describe('resolve (cache em disco)', () => {
    it('recorta, grava o PNG com alfa e as medidas, e devolve a figura', async () => {
      const cutout = await make().resolve(ASSETS.plain);
      expect(cutout).toMatchObject({ ok: true });
      if (!isCutoutReady(cutout)) return;
      const hash = cutoutCacheKey(ASSETS.plain);
      expect(cutout.url).toBe(`/uploads/commercials/spot-cutouts/${hash}.png`);
      expect(cutout.figure.neckRatio).toBe(0.3405);
      expect((await fs.readdir(cacheDir())).sort()).toEqual([`${hash}.json`, `${hash}.png`]);
      const meta = await sharp(path.join(cacheDir(), `${hash}.png`)).metadata();
      expect([meta.width, meta.height, meta.hasAlpha]).toEqual([300, 790, true]);
    });

    it('a segunda chamada lê o cache: a vista mestre não é lida de novo, nem por outro processo', async () => {
      const first = await make().resolve(ASSETS.plain);
      const second = await make().resolve(ASSETS.plain);
      expect(second).toEqual(first);
      expect(assetLookups).toEqual([ASSETS.plain]);
    });

    it('duas chamadas ao mesmo tempo no processo dividem um recorte só', async () => {
      const service = make();
      const [a, b] = await Promise.all([
        service.resolve(ASSETS.plain),
        service.resolve(ASSETS.plain),
      ]);
      expect(a).toEqual(b);
      expect(assetLookups).toEqual([ASSETS.plain]);
    });

    it('duas abas (dois processos) sem cache gravam o mesmo conteúdo: um arquivo final inteiro, sem sobra', async () => {
      const [a, b] = await Promise.all([
        make().resolve(ASSETS.plain),
        make().resolve(ASSETS.plain),
      ]);
      expect(a).toEqual(b);
      expect(assetLookups).toEqual([ASSETS.plain, ASSETS.plain]);
      const hash = cutoutCacheKey(ASSETS.plain);
      expect((await fs.readdir(cacheDir())).sort()).toEqual([`${hash}.json`, `${hash}.png`]);
      expect((await sharp(path.join(cacheDir(), `${hash}.png`)).metadata()).width).toBe(300);
    });

    it('a falha também fica em cache: fundo não liso recusa de novo sem recortar', async () => {
      expect(await make().resolve(ASSETS.textured)).toEqual({
        ok: false,
        reason: 'BODY_TILE_BORDER_NOT_UNIFORM',
      });
      expect(await make().resolve(ASSETS.textured)).toEqual({
        ok: false,
        reason: 'BODY_TILE_BORDER_NOT_UNIFORM',
      });
      expect(assetLookups).toEqual([ASSETS.textured]);
      const hash = cutoutCacheKey(ASSETS.textured);
      expect(JSON.parse(await fs.readFile(path.join(cacheDir(), `${hash}.json`), 'utf8'))).toEqual({
        failed: true,
        reason: 'BODY_TILE_BORDER_NOT_UNIFORM',
      });
    });

    it('sem vista mestre, ou sem o arquivo dela, é NO_MASTER_VIEW e nada vai para o cache', async () => {
      expect(await make().resolve(null)).toEqual({ ok: false, reason: 'NO_MASTER_VIEW' });
      expect(await make().resolve(ASSETS.nofile)).toEqual({ ok: false, reason: 'NO_MASTER_VIEW' });
      await expect(fs.readdir(cacheDir())).rejects.toThrow();
    });

    it('medidas sem o PNG (escrita interrompida) não valem: recorta de novo', async () => {
      await make().resolve(ASSETS.plain);
      const hash = cutoutCacheKey(ASSETS.plain);
      await fs.rm(path.join(cacheDir(), `${hash}.png`));
      assetLookups = [];
      expect(await make().resolve(ASSETS.plain)).toMatchObject({ ok: true });
      expect(assetLookups).toEqual([ASSETS.plain]);
      await expect(fs.access(path.join(cacheDir(), `${hash}.png`))).resolves.toBeUndefined();
    });

    it('a versão 2 do algoritmo (a regra do pescoço da cabeça grande, D-21) deixa o cache da versão 1 de lado', () => {
      expect(cutoutCacheKey('abc')).toBe(createHash('sha256').update('abc:2').digest('hex'));
      expect(cutoutCacheKey('abc')).not.toBe(createHash('sha256').update('abc:1').digest('hex'));
    });

    it('o nome do cache leva a versão do algoritmo: subir a versão invalida o cache', () => {
      expect(cutoutCacheKey('abc')).toBe(
        createHash('sha256').update(`abc:${SPOT_CUTOUT_ALGO_VERSION}`).digest('hex'),
      );
      expect(cutoutCacheKey('abc')).not.toBe(
        createHash('sha256')
          .update(`abc:${SPOT_CUTOUT_ALGO_VERSION + 1}`)
          .digest('hex'),
      );
    });
  });

  describe('maskOf', () => {
    it('depois do recorte o alfa já está na memória; outro processo o lê do PNG em cache, igual', async () => {
      const service = make();
      const cutout = await service.resolve(ASSETS.plain);
      if (!isCutoutReady(cutout)) throw new Error('recorte esperado');
      const spy = jest.spyOn(storage, 'readUploadsFile');
      const mask = await service.maskOf(cutout);
      expect([mask.width, mask.height]).toEqual([300, 790]);
      expect(await service.maskOf(cutout)).toBe(mask);
      expect(spy).not.toHaveBeenCalled();
      const fromDisk = await make().maskOf(cutout);
      expect(spy).toHaveBeenCalledTimes(1);
      expect(Buffer.from(fromDisk.data).equals(Buffer.from(mask.data))).toBe(true);
      expect([mask.data[0], mask.data[395 * 300 + 150]]).toEqual([0, 255]);
    });
  });

  describe('preview', () => {
    it('Fazendeiro: a resposta traz a url, as medidas e as 100 faixas', async () => {
      const view = await make().preview(USER, KIT, 3);
      expect(view).toMatchObject({
        kitId: KIT,
        bibleVersion: 3,
        width: 300,
        height: 790,
        neckRatio: 0.3405,
        defaults: { bust: 0.6, halfBody: 0.85 },
        cutRange: { min: 0.3705, max: 0.95 },
      });
      expect(view.url).toBe(
        `/uploads/commercials/spot-cutouts/${cutoutCacheKey(ASSETS.plain)}.png`,
      );
      expect(view.face).toEqual({ x: 0, y: 0, w: 1, h: 0.3405 });
      expect(view.bands).toHaveLength(100);
    });

    it('a versão substituída vale', async () => {
      bible.status = 'superseded';
      await expect(make().preview(USER, KIT, 3)).resolves.toMatchObject({ bibleVersion: 3 });
    });

    it('versão em rascunho: 422 BIBLE_NOT_APPROVED com o texto de hoje', async () => {
      bible.status = 'draft';
      await expect(make().preview(USER, KIT, 3)).rejects.toMatchObject({
        code: 'BIBLE_NOT_APPROVED',
        message: 'Aprove a Bíblia do personagem antes de criar um vídeo com ele.',
        details: { kitId: KIT },
      });
    });

    it('kit de outro usuário, kit ou versão que não existe: 404 BIBLE_NOT_FOUND, igual', async () => {
      for (const [user, kit, version] of [
        ['u2', KIT, 3],
        [USER, 'kit-x', 3],
        [USER, KIT, 9],
      ] as const) {
        const err: NotFoundException = await make()
          .preview(user, kit, version)
          .catch((e) => e);
        expect(err).toBeInstanceOf(NotFoundException);
        expect(err.getResponse()).toEqual({
          code: 'BIBLE_NOT_FOUND',
          message: 'Personagem não encontrado.',
        });
      }
    });

    it('fundo não liso: 422 SPOT_CHARACTER_CUTOUT_FAILED com o motivo, na primeira e na segunda', async () => {
      bible.masterViewAssetId = ASSETS.textured;
      for (let i = 0; i < 2; i += 1) {
        const err = await make()
          .preview(USER, KIT, 3)
          .catch((e) => e);
        expect(err).toBeInstanceOf(SpotRuleError);
        expect(err).toMatchObject({
          code: 'SPOT_CHARACTER_CUTOUT_FAILED',
          message: 'Não foi possível recortar o personagem para compor sobre a arte.',
          details: { reason: 'BODY_TILE_BORDER_NOT_UNIFORM' },
        });
      }
      expect(assetLookups).toEqual([ASSETS.textured]);
    });

    it('versão aprovada sem vista mestre: NO_MASTER_VIEW', async () => {
      bible.masterViewAssetId = null;
      await expect(make().preview(USER, KIT, 3)).rejects.toMatchObject({
        details: { reason: 'NO_MASTER_VIEW' },
      });
    });
  });
});
