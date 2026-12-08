import { createRequire } from 'module';
import * as fs from 'fs/promises';
import * as path from 'path';
import { bootCwd, resolveAppPath } from '../../common/config/uploads-dir';

/** Onde o carregador do carrossel e da peça (`loadRemotionModules`) e o preflight olham o pacote. */
export interface VideoTemplatesPackage {
  pkgDir: string;
  /** Pasta de onde `@remotion/bundler` e `@remotion/renderer` resolvem: a do pacote com `MC_VIDEO_TEMPLATES_DIR`, a do backend sem ela. */
  remotionRoot: string;
  /** `remotionEntry` do `package.json` do pacote, ou `src/index.ts`: a entrada do bundle. */
  entryPoint: string;
  /** Núcleo compilado (`dist/cjs/core/index.js`), carregado por `import()` na montagem. */
  corePath: string;
  version?: string;
}

/**
 * Resolve o pacote `@chroma/video-templates`: a pasta de `MC_VIDEO_TEMPLATES_DIR` (relativa vale a
 * partir do diretório de boot, `resolveAppPath`) ou o pacote instalado em `node_modules`. Lança se
 * a pasta não tem `package.json` ou o pacote não está instalado; NÃO confere a entrada nem o
 * núcleo (o preflight os confere, o carregador deixa o `import()`/bundle falhar como sempre).
 */
export async function resolveVideoTemplatesPackage(
  env: NodeJS.ProcessEnv = process.env,
): Promise<VideoTemplatesPackage> {
  const templatesDir = (env.MC_VIDEO_TEMPLATES_DIR ?? '').trim();
  let pkgDir: string;
  let remotionRoot: string;
  if (templatesDir) {
    pkgDir = resolveAppPath(templatesDir);
    remotionRoot = pkgDir;
  } else {
    remotionRoot = bootCwd();
    const resolveFrom = createRequire(path.join(remotionRoot, 'package.json'));
    pkgDir = path.dirname(resolveFrom.resolve('@chroma/video-templates/package.json'));
  }
  const pkg = JSON.parse(await fs.readFile(path.join(pkgDir, 'package.json'), 'utf8')) as {
    remotionEntry?: string;
    version?: string;
  };
  return {
    pkgDir,
    remotionRoot,
    entryPoint: path.join(pkgDir, pkg.remotionEntry ?? 'src/index.ts'),
    corePath: path.join(pkgDir, 'dist', 'cjs', 'core', 'index.js'),
    version: pkg.version,
  };
}
