import { RenderRequirementCheck } from './render-preflight';
import { pathAccessible } from './path-accessible';
import { RemotionPackagesResolution } from './resolve-remotion-packages';
import { resolveVideoTemplatesPackage } from './resolve-video-templates-package';
import { PROOF_TIMEOUT_MS, ProofProcessRunner } from './run-proof-process';

export interface VideoTemplatesCheckDeps {
  resolveRemotion(root: string): RemotionPackagesResolution;
  runProof: ProofProcessRunner;
  timeoutMs?: number;
}

const PACKAGE = '@chroma/video-templates';

const failed = (detail: string): RenderRequirementCheck => ({
  id: 'templates',
  ok: false,
  version: null,
  detail,
});

/** Carrega o núcleo num processo à parte (executa código do pacote), como o `import()` da montagem. */
async function coreLoads(corePath: string, deps: VideoTemplatesCheckDeps): Promise<boolean> {
  const result = await deps.runProof(
    process.execPath,
    ['-e', 'require(process.argv[1])', corePath],
    {
      timeoutMs: deps.timeoutMs ?? PROOF_TIMEOUT_MS,
    },
  );
  return result.code === 0 && !result.timedOut;
}

/**
 * Requisito `templates` (change 63, D-1 (c), D-5 (a)): o pacote de templates está inteiro para o
 * carregador do carrossel e da peça (`loadRemotionModules`): a pasta com `package.json`, o núcleo
 * compilado, a entrada do bundle, o bundler e o renderer resolvidos a partir dele e o núcleo
 * carregável. Os motivos são fixos e sem caminho de disco (o health é público). Nunca lança.
 */
export async function checkVideoTemplates(
  env: NodeJS.ProcessEnv,
  deps: VideoTemplatesCheckDeps,
): Promise<RenderRequirementCheck> {
  const templates = await resolveVideoTemplatesPackage(env).catch(() => null);
  if (!templates) return failed(`${PACKAGE}: não encontrado`);
  if (!(await pathAccessible(templates.corePath))) {
    return failed(`${PACKAGE}: sem o núcleo compilado (dist/cjs/core/index.js)`);
  }
  if (!(await pathAccessible(templates.entryPoint))) {
    return failed(`${PACKAGE}: sem a entrada do bundle`);
  }
  const packages = deps.resolveRemotion(templates.remotionRoot);
  if (!packages.ok) return failed(`${packages.pkg}: não encontrado a partir do pacote`);
  if (!(await coreLoads(templates.corePath, deps)))
    return failed(`${PACKAGE}: o núcleo não carregou`);
  return { id: 'templates', ok: true, version: templates.version ?? PACKAGE };
}
