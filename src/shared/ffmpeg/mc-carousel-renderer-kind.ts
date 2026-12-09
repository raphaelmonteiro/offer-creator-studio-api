export type McCarouselRendererKind = 'remotion' | 'mock';

/**
 * Renderizador do F2 e do spot: override explícito (`MC_CAROUSEL_RENDERER`), senão mock com o
 * pipeline mock, senão Remotion. Mora em `shared/` porque a montagem (módulo commercials) e o
 * preflight do worker (`shared/ffmpeg`) têm de decidir pela MESMA regra, e `shared` não importa
 * de `modules/` (change 63, A-2).
 */
export function mcCarouselRendererKind(
  env: NodeJS.ProcessEnv = process.env,
): McCarouselRendererKind {
  const forced = (env.MC_CAROUSEL_RENDERER ?? '').trim().toLowerCase();
  if (forced === 'remotion' || forced === 'mock') return forced;
  return (env.MC_PIPELINE_PROVIDER || 'mock') === 'mock' ? 'mock' : 'remotion';
}
