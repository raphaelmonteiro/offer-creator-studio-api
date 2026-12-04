import * as http from 'http';
import type { AddressInfo } from 'net';
import * as path from 'path';

export interface TestAssetServer {
  /** Origem do servidor (`http://127.0.0.1:<porta>`), sem barra no fim. */
  baseUrl: string;
  close(): Promise<void>;
}

const TYPES: Record<string, string> = { '.png': 'image/png', '.wav': 'audio/wav' };

/** Servidor local das mídias do render de teste: `/<nome>` devolve o buffer de `files[nome]`, o resto é 404. */
export async function startAssetServer(files: Record<string, Buffer>): Promise<TestAssetServer> {
  const server = http.createServer((req, res) => {
    const name = (req.url ?? '').replace(/^\//, '').split('?')[0];
    const body = files[name];
    if (!body) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(name)] ?? 'application/octet-stream',
      'Content-Length': body.length,
    });
    res.end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
