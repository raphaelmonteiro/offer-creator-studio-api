import * as sharp from 'sharp';

/** As cores da prancha do Mercado Bom Preço (a change 58 as usa em "Cores do logo do cliente"). */
export const BOM_PRECO_GREEN = '#166534';
export const BOM_PRECO_RED = '#D7261E';

/** O logo desenhado do Mercado Bom Preço (PNG 600 x 240, sem provedor): faixa verde com o selo vermelho. */
export function bomPrecoLogoPng(): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="240">
    <rect width="600" height="240" rx="36" fill="${BOM_PRECO_GREEN}"/>
    <circle cx="120" cy="120" r="80" fill="${BOM_PRECO_RED}"/>
    <text x="120" y="142" font-family="DejaVu Sans, sans-serif" font-size="64" font-weight="700" fill="#FFFFFF" text-anchor="middle">%</text>
    <text x="360" y="112" font-family="DejaVu Sans, sans-serif" font-size="56" font-weight="700" fill="#FFFFFF" text-anchor="middle">Mercado</text>
    <text x="360" y="176" font-family="DejaVu Sans, sans-serif" font-size="56" font-weight="700" fill="#FFFFFF" text-anchor="middle">Bom Preço</text>
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}
