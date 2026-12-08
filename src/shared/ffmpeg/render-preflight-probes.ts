import { RemotionPackagesResolution } from './resolve-remotion-packages';

/** Token de injeção opcional: os testes entregam provas simuladas; em produção valem as reais. */
export const RENDER_PREFLIGHT_PROBES = 'RENDER_PREFLIGHT_PROBES';

/**
 * O que o `RenderPreflightService` chama para provar o Remotion no worker, como dependência
 * substituível (change 63, A-7): o host dos testes tem os módulos e o pacote instalados, então uma
 * prova real passaria sempre e não exercitaria nenhum dos cenários de falha.
 */
export interface RenderPreflightProbes {
  /** `@remotion/bundler` e `@remotion/renderer` a partir da raiz dada (`resolveRemotionPackages`). */
  resolveRemotion(root: string): RemotionPackagesResolution;
}
