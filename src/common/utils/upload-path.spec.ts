import * as path from 'path';
import { localUploadPath, toUploadsPath } from './upload-path';

const DIR = path.resolve('/srv/uploads');

describe('localUploadPath', () => {
  it('leva o endereço completo ou relativo ao arquivo dentro da pasta de envios', () => {
    const file = path.join(DIR, 'gallery', 'a.png');

    expect(localUploadPath(DIR, '/uploads/gallery/a.png')).toBe(file);
    expect(localUploadPath(DIR, 'http://host/uploads/gallery/a.png')).toBe(file);
  });

  it('recusa o que está fora da pasta de envios', () => {
    expect(localUploadPath(DIR, 'http://host/fotos/a.png')).toBeNull();
    expect(localUploadPath(DIR, '/uploads/../../etc/passwd')).toBeNull();
    expect(toUploadsPath(null)).toBeNull();
  });
});
