import * as sharp from 'sharp';

export type SeedKitArt = 'plain' | 'textured' | 'bobblehead';

const WIDTH = 768;
const HEIGHT = 1024;

/** Um personagem de formas simples: corpo, cabeça de raio `head`, olhos e boca (a vista mestre do kit de teste). */
function figure(
  head: number,
  body: { w: number; h: number },
  colors: { skin: string; shirt: string },
): string {
  const centerX = WIDTH / 2;
  const headY = 330;
  const bodyTop = headY + head * 0.8;
  return [
    `<rect x="${centerX - body.w / 2}" y="${bodyTop}" width="${body.w}" height="${body.h}" rx="60" fill="${colors.shirt}"/>`,
    `<circle cx="${centerX}" cy="${headY}" r="${head}" fill="${colors.skin}"/>`,
    `<circle cx="${centerX - head * 0.35}" cy="${headY - head * 0.1}" r="${head * 0.09}" fill="#1A1A1A"/>`,
    `<circle cx="${centerX + head * 0.35}" cy="${headY - head * 0.1}" r="${head * 0.09}" fill="#1A1A1A"/>`,
    `<rect x="${centerX - head * 0.28}" y="${headY + head * 0.35}" width="${head * 0.56}" height="${head * 0.14}" rx="${head * 0.07}" fill="#7A1F1F"/>`,
  ].join('');
}

const BACKGROUNDS: Record<SeedKitArt, string> = {
  plain: '<rect width="100%" height="100%" fill="#F2F2F2"/>',
  textured:
    '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2E7D32"/>' +
    '<stop offset="1" stop-color="#F9A825"/></linearGradient>' +
    '<pattern id="p" width="48" height="48" patternUnits="userSpaceOnUse"><circle cx="12" cy="12" r="8" fill="#FFFFFF" fill-opacity="0.35"/>' +
    '<rect x="30" y="30" width="12" height="12" fill="#000000" fill-opacity="0.18"/></pattern></defs>' +
    '<rect width="100%" height="100%" fill="url(#g)"/><rect width="100%" height="100%" fill="url(#p)"/>',
  bobblehead: '<rect width="100%" height="100%" fill="#DDEBFF"/>',
};

const FIGURES: Record<SeedKitArt, string> = {
  plain: figure(150, { w: 300, h: 520 }, { skin: '#F1C27D', shirt: '#166534' }),
  textured: figure(140, { w: 320, h: 540 }, { skin: '#C68642', shirt: '#D7261E' }),
  // cabeção 3D: a cabeça passa de metade da altura da figura, com o corpo curto
  bobblehead: figure(260, { w: 200, h: 260 }, { skin: '#E0AC69', shirt: '#6A1B9A' }),
};

/**
 * O PNG de teste de um kit (768 x 1024, sem provedor): "plain" tem fundo liso, "textured" tem fundo com degradê e
 * estampa, "bobblehead" é o cabeção 3D de corpo curto sobre fundo liso.
 */
export function seedKitArtPng(kind: SeedKitArt): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}">${BACKGROUNDS[kind]}${FIGURES[kind]}</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}
