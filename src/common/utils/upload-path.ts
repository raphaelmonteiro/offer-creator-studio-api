import * as path from 'path';

const MARKER = '/uploads/';

/** O trecho `/uploads/...` de um endereço gravado (relativo ou completo); null fora dele. */
export function toUploadsPath(url: string | null): string | null {
  if (!url) return null;
  const index = url.indexOf(MARKER);
  return index >= 0 ? url.slice(index) : null;
}

/** Caminho no disco de um endereço `/uploads/*`, sem deixar sair da pasta de envios. */
export function localUploadPath(uploadsDir: string, url: string): string | null {
  const uploadsPath = toUploadsPath(url);
  if (!uploadsPath) return null;
  const filePath = path.resolve(uploadsDir, uploadsPath.slice(MARKER.length));
  return filePath.startsWith(uploadsDir + path.sep) ? filePath : null;
}
