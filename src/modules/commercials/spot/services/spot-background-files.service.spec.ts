import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { McStorageService } from '../../services/mc-storage.service';
import { SpotBackgroundFilesService } from './spot-background-files.service';

const DRAFT = randomUUID();
const BACKGROUND = randomUUID();
const bytes = (text: string) => Buffer.from(text);

describe('SpotBackgroundFilesService', () => {
  let dir: string;
  let service: SpotBackgroundFilesService;
  const onDisk = (...parts: string[]) => path.join(dir, ...parts);
  const present = (file: string) =>
    fs.access(file).then(
      () => true,
      () => false,
    );

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'spot-background-files-'));
    service = new SpotBackgroundFilesService(
      new McStorageService(new ConfigService({ UPLOAD_DEST: dir })),
    );
  });
  afterEach(() => fs.rm(dir, { recursive: true, force: true }));

  it('grava a imagem e a miniatura na pasta do rascunho e devolve as URLs de uploads', async () => {
    const urls = await service.save(DRAFT, BACKGROUND, {
      image: bytes('png'),
      thumb: bytes('jpg'),
    });

    expect(urls).toEqual({
      imageUrl: `/uploads/commercials/spot-compose/${DRAFT}/${BACKGROUND}.png`,
      thumbUrl: `/uploads/commercials/spot-compose/${DRAFT}/${BACKGROUND}-thumb.jpg`,
    });
    expect(
      (
        await fs.readFile(onDisk('commercials', 'spot-compose', DRAFT, `${BACKGROUND}.png`))
      ).toString(),
    ).toBe('png');
    expect(await fs.readdir(onDisk('commercials', 'spot-compose', DRAFT))).toHaveLength(2);
  });

  it('exists diz se o arquivo da URL está em uploads', async () => {
    const { imageUrl } = await service.save(DRAFT, BACKGROUND, {
      image: bytes('a'),
      thumb: bytes('b'),
    });

    expect(await service.exists(imageUrl)).toBe(true);
    expect(await service.exists(`/uploads/commercials/spot-compose/${DRAFT}/outro.png`)).toBe(
      false,
    );
    expect(await service.exists('/fora/de/uploads.png')).toBe(false);
  });

  it('remove apaga só os arquivos das URLs, e o que não existe não é erro', async () => {
    const first = await service.save(DRAFT, BACKGROUND, { image: bytes('a'), thumb: bytes('b') });
    const other = await service.save(DRAFT, randomUUID(), { image: bytes('c'), thumb: bytes('d') });

    await service.remove([
      first.imageUrl,
      first.thumbUrl,
      `/uploads/commercials/spot-compose/${DRAFT}/nunca.png`,
    ]);

    expect(await service.exists(first.imageUrl)).toBe(false);
    expect(await service.exists(first.thumbUrl)).toBe(false);
    expect(await service.exists(other.imageUrl)).toBe(true);
    expect(await service.exists(other.thumbUrl)).toBe(true);
  });

  it('removeDraftFolder apaga a pasta do rascunho com tudo dentro e deixa a de outro rascunho', async () => {
    const otherDraft = randomUUID();
    await service.save(DRAFT, BACKGROUND, { image: bytes('a'), thumb: bytes('b') });
    await service.save(DRAFT, randomUUID(), { image: bytes('a'), thumb: bytes('b') });
    const kept = await service.save(otherDraft, BACKGROUND, {
      image: bytes('a'),
      thumb: bytes('b'),
    });

    await service.removeDraftFolder(DRAFT);

    expect(await present(onDisk('commercials', 'spot-compose', DRAFT))).toBe(false);
    expect(await service.exists(kept.imageUrl)).toBe(true);
  });

  it('removeDraftFolder com a pasta ausente não falha, nem repetido', async () => {
    await expect(service.removeDraftFolder(DRAFT)).resolves.toBeUndefined();
    await expect(service.removeDraftFolder(DRAFT)).resolves.toBeUndefined();
  });

  it('o id do rascunho com ../ não sai da pasta de fundos (basename)', () => {
    expect(service.relDir('../../etc')).toBe('commercials/spot-compose/etc');
  });
});
