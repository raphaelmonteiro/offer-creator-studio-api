import type { SpotPieceLayout } from '../domain/spot-piece-layout';

export interface SpotPieceRenderItem {
  name: string;
  price: string;
  unit: string | null;
  /** Bytes da foto (png/jpeg/webp) já lidos do disco local. */
  photo: Buffer;
}

export interface SpotPieceRenderRequest {
  layout: SpotPieceLayout;
  /** '#RRGGBB' */
  color: string;
  items: SpotPieceRenderItem[];
  logo: Buffer | null;
}

/**
 * Desenha a peça montada (D55). Classe abstrata = token de injeção: produção usa a implementação
 * `sharp`; testes de serviço e de rota injetam um fake que devolve PNG liso.
 */
export abstract class SpotPieceRenderer {
  /** PNG sem perdas do tamanho exato do formato. */
  abstract render(request: SpotPieceRenderRequest): Promise<Buffer>;
  /** Autoverificação (fonte/`sharp` desenham texto), em cache por processo. */
  abstract isAvailable(): Promise<boolean>;
}
