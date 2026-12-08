import { createRequire } from 'module';
import * as path from 'path';

/** Pacotes do Remotion que a montagem carrega com `import()` (o backend os compila sem eles). */
export const REMOTION_PACKAGES = ['@remotion/bundler', '@remotion/renderer'] as const;
export type RemotionPackageName = (typeof REMOTION_PACKAGES)[number];

/**
 * `ok: true` traz os dois caminhos; `ok: false` traz o pacote que falhou e o motivo. Interface
 * simples e não união: o projeto compila com `strictNullChecks` desligado, que não estreita união.
 */
export interface RemotionPackagesResolution {
  ok: boolean;
  bundler?: string;
  renderer?: string;
  /** O primeiro pacote que não resolveu (na ordem bundler, renderer). */
  pkg?: RemotionPackageName;
  /** Motivo curto e fixo, sem caminho nem texto da mensagem do Node (o `/v1/health` é público). */
  reason?: string;
}

/**
 * Resolve `@remotion/bundler` e `@remotion/renderer` a partir de `root` (a pasta com o
 * `package.json` de onde o `require` parte): `bootCwd()` para o spot, a pasta do pacote de
 * templates para o carrossel e a peça. Os carregadores (`loadSpotRemotionModules`,
 * `loadRemotionModules`) e o preflight do worker chamam esta função, para a checagem provar
 * exatamente o que a montagem usa. Não lança.
 */
export function resolveRemotionPackages(root: string): RemotionPackagesResolution {
  const resolveFrom = createRequire(path.join(root, 'package.json'));
  const paths: string[] = [];
  for (const pkg of REMOTION_PACKAGES) {
    try {
      paths.push(resolveFrom.resolve(pkg));
    } catch {
      return { ok: false, pkg, reason: `${pkg}: não encontrado` };
    }
  }
  return { ok: true, bundler: paths[0], renderer: paths[1] };
}
