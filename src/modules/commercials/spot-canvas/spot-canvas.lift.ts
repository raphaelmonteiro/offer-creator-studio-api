/** Aumento máximo do destaque `lift` (1,04×, pelo centro da caixa; 60, D-19). */
const LIFT_MAX_GROWTH = 0.04;
/** Opacidade máxima da sombra do destaque `lift` (0 8px 24px, preta a 35 %). */
const LIFT_SHADOW_ALPHA = 0.35;

/**
 * Efeito do destaque `lift` na intensidade `t` (0 a 1, a `highlightOpacity` do quadro): escala pelo
 * centro e sombra, os dois crescendo juntos. Em `t = 0` a caixa é igual à arte por baixo.
 */
export function liftEffect(t: number): { transform: string; boxShadow: string } {
  const round = (n: number) => Number(n.toFixed(4));
  return {
    transform: `scale(${round(1 + LIFT_MAX_GROWTH * t)})`,
    boxShadow: `0 8px 24px rgba(0,0,0,${round(LIFT_SHADOW_ALPHA * t)})`,
  };
}
