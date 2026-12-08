import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

export interface TemplatesPackageOptions {
  /** Corpo de `dist/cjs/core/index.js`; `null` = o núcleo não foi compilado. */
  core?: string | null;
  /** `remotionEntry` do `package.json`; ausente = `src/index.ts`. */
  remotionEntry?: string;
  /** Cria o arquivo de entrada do bundle (padrão: sim). */
  entry?: boolean;
  /** Pacotes do Remotion instalados no `node_modules` do pacote. */
  remotion?: Array<'bundler' | 'renderer'>;
}

/** Pacote `@chroma/video-templates` falso numa pasta temporária (a pasta é o `MC_VIDEO_TEMPLATES_DIR`). */
export function videoTemplatesPackage(options: TemplatesPackageOptions = {}): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'video-templates-'));
  const write = (rel: string, body: string) => {
    const file = path.join(dir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body);
  };
  write(
    'package.json',
    JSON.stringify({
      name: '@chroma/video-templates',
      version: '9.9.9',
      ...(options.remotionEntry ? { remotionEntry: options.remotionEntry } : {}),
    }),
  );
  if (options.entry !== false) write(options.remotionEntry ?? 'src/index.ts', '// entrada');
  const core = options.core === undefined ? 'module.exports = {};' : options.core;
  if (core !== null) write('dist/cjs/core/index.js', core);
  for (const name of options.remotion ?? ['bundler', 'renderer']) {
    write(
      `node_modules/@remotion/${name}/package.json`,
      `{"name":"@remotion/${name}","main":"index.js"}`,
    );
    write(`node_modules/@remotion/${name}/index.js`, 'module.exports = {};');
  }
  return dir;
}
