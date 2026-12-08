import { HttpException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import * as sharp from 'sharp';
import type { Repository } from 'typeorm';
import { FlyerProDocument } from '../entities/flyer-pro-document.entity';
import { imageOf, uploaded } from '../testing/flyer-pro-thumbnail.fixture';
import { FlyerProThumbnailService } from './flyer-pro-thumbnail.service';

const ID = '2c1d7e9b-4f6a-4b1e-9a3d-7e5f0c8b6a21';

function setup(options: { exists?: boolean; affected?: number } = {}) {
  const query = { set: jest.fn(), where: jest.fn(), update: jest.fn(), execute: jest.fn() };
  query.update.mockReturnValue(query);
  query.set.mockReturnValue(query);
  query.where.mockReturnValue(query);
  query.execute.mockResolvedValue({ affected: options.affected ?? 1 });
  const documents = {
    existsBy: jest.fn().mockResolvedValue(options.exists ?? true),
    createQueryBuilder: jest.fn().mockReturnValue(query),
  };
  return { documents, query };
}

async function failureOf(promise: Promise<unknown>) {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(HttpException);
  return {
    status: (error as HttpException).getStatus(),
    body: (error as HttpException).getResponse() as { code: string },
  };
}

describe('FlyerProThumbnailService', () => {
  let dir: string;
  const fileOf = () => path.join(dir, 'flyer-pro', 'thumbnails', `${ID}.jpg`);
  const build = (mock: ReturnType<typeof setup>) =>
    new FlyerProThumbnailService(
      mock.documents as unknown as Repository<FlyerProDocument>,
      new ConfigService({ UPLOAD_DEST: dir }),
    );

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'flyer-pro-thumbnail-'));
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('grava o JPEG de 640 px em flyer-pro/thumbnails/<id>.jpg e devolve a URL relativa com o ?v= do momento', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(1765150000000);
    const mock = setup();

    const result = await build(mock).save(
      ID,
      uploaded(await imageOf('png', 1280, 1600), 'image/png'),
    );

    expect(result).toEqual({
      thumbnailUrl: `/uploads/flyer-pro/thumbnails/${ID}.jpg?v=1765150000000`,
    });
    expect(await sharp(fileOf()).metadata()).toMatchObject({
      format: 'jpeg',
      width: 640,
      height: 800,
    });
  });

  it('a coluna recebe a URL e só ela: nada de revision, updatedAt nem updatedByUserId, e só o encarte vivo', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(1765150000000);
    const mock = setup();

    await build(mock).save(ID, uploaded(await imageOf('jpeg', 100, 100), 'image/jpeg'));

    expect(mock.query.update).toHaveBeenCalledWith(FlyerProDocument);
    expect(mock.query.set).toHaveBeenCalledWith({
      thumbnailUrl: `/uploads/flyer-pro/thumbnails/${ID}.jpg?v=1765150000000`,
    });
    expect(mock.query.where).toHaveBeenCalledWith('id = :id AND "deletedAt" IS NULL', { id: ID });
  });

  it('enviar de novo troca o arquivo e o ?v=, sem deixar temporário na pasta', async () => {
    const now = jest.spyOn(Date, 'now');
    const service = build(setup());
    now.mockReturnValue(1000);
    const first = await service.save(ID, uploaded(await imageOf('png', 300, 400), 'image/png'));
    now.mockReturnValue(2000);

    const second = await service.save(ID, uploaded(await imageOf('png', 200, 100), 'image/png'));

    expect(first.thumbnailUrl).toMatch(/\?v=1000$/);
    expect(second.thumbnailUrl).toMatch(/\?v=2000$/);
    expect(await sharp(fileOf()).metadata()).toMatchObject({ width: 200, height: 100 });
    expect(await fs.readdir(path.dirname(fileOf()))).toEqual([`${ID}.jpg`]);
  });

  it('encarte inexistente ou excluído: 404 FLYER_PRO_NOT_FOUND, sem arquivo nem coluna', async () => {
    const mock = setup({ exists: false });

    const failure = await failureOf(
      build(mock).save(ID, uploaded(await imageOf('png', 100, 100), 'image/png')),
    );

    expect(failure).toEqual({
      status: 404,
      body: expect.objectContaining({ code: 'FLYER_PRO_NOT_FOUND' }),
    });
    expect(mock.query.execute).not.toHaveBeenCalled();
    await expect(fs.access(fileOf())).rejects.toThrow();
  });

  it('encarte excluído entre a conferência e a gravação: 404 e nada além do arquivo', async () => {
    const mock = setup({ affected: 0 });

    const failure = await failureOf(
      build(mock).save(ID, uploaded(await imageOf('png', 100, 100), 'image/png')),
    );

    expect(failure.status).toBe(404);
    expect(failure.body.code).toBe('FLYER_PRO_NOT_FOUND');
  });

  it('imagem recusada: 422, a coluna não muda e a miniatura anterior continua no disco', async () => {
    const service = build(setup());
    await service.save(ID, uploaded(await imageOf('png', 300, 400), 'image/png'));
    const before = await fs.readFile(fileOf());
    const mock = setup();

    const failure = await failureOf(
      build(mock).save(ID, uploaded(Buffer.from('não é imagem'), 'image/png')),
    );

    expect(failure).toEqual({
      status: 422,
      body: expect.objectContaining({ code: 'FLYER_PRO_THUMBNAIL_INVALID' }),
    });
    expect(mock.query.execute).not.toHaveBeenCalled();
    expect(await fs.readFile(fileOf())).toEqual(before);
  });

  it('sem arquivo: 422 FLYER_PRO_THUMBNAIL_INVALID', async () => {
    const failure = await failureOf(build(setup()).save(ID, undefined));

    expect(failure.status).toBe(422);
    expect(failure.body.code).toBe('FLYER_PRO_THUMBNAIL_INVALID');
  });
});
