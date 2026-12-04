/** O nome da cor pelo matiz, sem o "do logo": Vermelho, Laranja, Amarelo, Verde, Azul, Roxo, Rosa, Marrom, Cinza, Preto ou Branco. */
export function logoColorName(r: number, g: number, b: number): string {
  const [red, green, blue] = [r, g, b].map((value) => value / 255);
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const lightness = (max + min) / 2;
  const chroma = max - min;
  const saturation = chroma === 0 ? 0 : chroma / (1 - Math.abs(2 * lightness - 1));
  if (lightness < 0.12) return 'Preto';
  if (saturation < 0.12) return grayName(lightness);
  return hueName(hueOf({ red, green, blue }, max, chroma), lightness);
}

function grayName(lightness: number): string {
  if (lightness > 0.88) return 'Branco';
  return lightness < 0.18 ? 'Preto' : 'Cinza';
}

/** O matiz em graus, de 0 a 360. */
function hueOf(
  rgb: { red: number; green: number; blue: number },
  max: number,
  chroma: number,
): number {
  const { red, green, blue } = rgb;
  let hue: number;
  if (max === red) hue = ((green - blue) / chroma) % 6;
  else if (max === green) hue = (blue - red) / chroma + 2;
  else hue = (red - green) / chroma + 4;
  return (hue * 60 + 360) % 360;
}

/** Faixas de matiz: laranja e amarelo escuros viram marrom. */
function hueName(hue: number, lightness: number): string {
  if (hue >= 345 || hue < 15) return 'Vermelho';
  if (hue < 70) return lightness < 0.38 ? 'Marrom' : hue < 40 ? 'Laranja' : 'Amarelo';
  if (hue < 170) return 'Verde';
  if (hue < 260) return 'Azul';
  if (hue < 300) return 'Roxo';
  return 'Rosa';
}
