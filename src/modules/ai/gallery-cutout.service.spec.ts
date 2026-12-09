import { promises as fs } from 'fs';
import * as os from 'os';
import * as path from 'path';
import { cutoutFilename, GalleryCutoutService } from './gallery-cutout.service';

const SOURCE = {
  id: 'foto-1',
  filename: 'doce.jpg',
  url: 'http://host/uploads/gallery/doce.jpg',
  mimeType: 'image/jpeg',
};

describe('GalleryCutoutService', () => {
  let dir: string;
  let existing: Record<string, unknown> | null;
  const removeBackground = jest.fn();
  const registerImportedImage = jest.fn();

  const service = () => {
    const findOne = jest.fn(({ where }) => Promise.resolve(where.id ? SOURCE : existing));
    const metadata = { ean: '1', eanSource: 'dotcompany', eanVerifiedBy: 'exact' };
    return new GalleryCutoutService(
      {
        getRepository: () => ({ findOne }),
        query: () => Promise.resolve([{ metadata }]),
      } as never,
      { registerImportedImage } as never,
      { removeBackground } as never,
      { get: () => dir } as never,
    );
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    existing = null;
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cutout-'));
    await fs.mkdir(path.join(dir, 'gallery'));
    await fs.writeFile(path.join(dir, 'gallery', 'doce.jpg'), 'jpg');
    await fs.writeFile(path.join(dir, 'gallery', 'novo.png'), 'png!');
    removeBackground.mockResolvedValue({ url: '/uploads/gallery/novo.png' });
    registerImportedImage.mockResolvedValue({ image: { id: 'nova' } });
  });

  afterEach(() => fs.rm(dir, { recursive: true, force: true }));

  it('cria a cópia na Galeria, sem o selo de foto exata do catálogo', async () => {
    await expect(service().cutout('foto-1')).resolves.toEqual({ id: 'nova' });
    expect(registerImportedImage).toHaveBeenCalledWith({
      filename: cutoutFilename('foto-1'),
      url: '/uploads/gallery/novo.png',
      mimeType: 'image/png',
      size: 4,
      metadata: { ean: '1' },
    });
  });

  it('reaproveita a cópia já feita, sem chamar o serviço pago', async () => {
    existing = { id: 'feita' };

    await expect(service().cutout('foto-1')).resolves.toEqual({ id: 'feita' });
    expect(removeBackground).not.toHaveBeenCalled();
  });
});
