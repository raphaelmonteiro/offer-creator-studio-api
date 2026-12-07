import { SpotPieceFormat } from './spot-piece-layout';

/** A linha de regras do pedido: o fundo nunca leva o que a peça põe por cima (D-7, requisito "Prompt e tamanho da imagem"). */
export const BACKGROUND_PROMPT_RULES =
  'Regras: sem texto legível, sem letras ou números, sem logotipos, sem preços, sem produtos de marcas reais e sem pessoas identificáveis.';

const FORMAT_LINE: Record<SpotPieceFormat, string> = {
  '9:16': 'Formato 9:16 (vertical, tela cheia de celular).',
  '4:5': 'Formato 4:5 (retrato, feed).',
};

/**
 * O pedido ao provedor de imagem: o que o fundo é, o formato da peça, a descrição do operador (já aparada) e a linha de
 * regras. Quem põe texto, preço, logo e personagem é a peça, por cima do fundo.
 */
export function buildBackgroundPrompt(input: { prompt: string; format: SpotPieceFormat }): string {
  return [
    'Imagem de fundo para uma peça de ofertas de supermercado, sem nenhum elemento em primeiro plano.',
    FORMAT_LINE[input.format],
    `Descrição: ${input.prompt}`,
    BACKGROUND_PROMPT_RULES,
  ].join('\n');
}

/**
 * O pedido de ajuste de um fundo já gerado: a mudança do operador sobre a imagem enviada, mantendo o resto, com as mesmas
 * regras do que o fundo não leva.
 */
export function buildBackgroundEditPrompt(input: {
  prompt: string;
  format: SpotPieceFormat;
}): string {
  return [
    'Esta é a imagem de fundo de uma peça de ofertas de supermercado. Faça só a mudança pedida e mantenha o resto igual.',
    FORMAT_LINE[input.format],
    `Mudança: ${input.prompt}`,
    BACKGROUND_PROMPT_RULES,
  ].join('\n');
}
