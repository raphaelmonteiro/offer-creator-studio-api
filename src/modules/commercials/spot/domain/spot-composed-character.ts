import type { SpotComposeFraming } from './spot-compose-descriptor';

/** O personagem do modo "Compor a peça" como o motor o pede (change 61, D-17). */
export interface SpotComposedCharacter {
  framing: SpotComposeFraming;
  /** Linha do corte (fração da altura da figura) do busto e do meio corpo; `null` no inteiro e no cortado na borda. */
  cutRatio: number | null;
  /** Largura / altura do retângulo do personagem na peça: a entrada da janela do motor (`composedEngineWindow`). */
  targetAspect: number;
}
