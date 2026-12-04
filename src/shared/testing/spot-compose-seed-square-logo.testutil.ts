import * as sharp from 'sharp';

/** O logo quadrado do terceiro cliente da semente (PNG 400 x 400, sem provedor): o teste da proporção travada da 59. */
export function squareLogoPng(): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400">
    <rect width="400" height="400" rx="48" fill="#1D4ED8"/>
    <circle cx="200" cy="200" r="120" fill="#FACC15"/>
    <text x="200" y="232" font-family="DejaVu Sans, sans-serif" font-size="96" font-weight="700" fill="#1D4ED8" text-anchor="middle">EQ</text>
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}
