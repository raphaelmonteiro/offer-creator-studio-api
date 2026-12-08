import { CompositorProof, CompositorProofInput } from './prove-remotion-compositor';
import { RemotionPackagesResolution } from './resolve-remotion-packages';
import { ProofProcessRunner } from './run-proof-process';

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
  /**
   * Roda uma prova num processo filho com limite de tempo (`runProofProcess`), nas duas checagens
   * que executam código de fora do worker: a carga do núcleo de templates (`check-video-templates.ts`)
   * e, na prova do compositor, a geração do MP4 pelo ffmpeg e a leitura dos metadados
   * (`prove-remotion-compositor.ts`).
   */
  runProof: ProofProcessRunner;
  /** O compositor sobe e lê um vídeo (`proveRemotionCompositor`), em processo separado e com limite. */
  proveCompositor(input: CompositorProofInput): Promise<CompositorProof>;
}
