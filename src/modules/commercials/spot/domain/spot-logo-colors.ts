import { deltaE76, McLab, rgbToLab } from '../../domain/mc-cutout-key';
import { logoColorName } from './spot-logo-color-name';

/** Uma cor do logo como a rota a devolve: o nome ("Verde do logo") e o `#RRGGBB` em maiúsculas. */
export interface SpotLogoColor {
  name: string;
  color: string;
}

/** A imagem do logo já reduzida, em RGBA cru (4 bytes por pixel). */
export interface SpotLogoPixels {
  data: Uint8Array;
}

const ALPHA_MIN = 128;
/** Pixel quase branco: os três canais acima disto. */
const NEAR_WHITE = 240;
/** Cores a menos que isto (ΔE76 em Lab) uma da outra são a mesma. */
const SAME_COLOR_DISTANCE = 12;
/** Fatia mínima dos pixels que sobram para a cor entrar na resposta. */
const MIN_SHARE = 0.05;
const MAX_COLORS = 3;

interface Cluster {
  rgb: [number, number, number];
  lab: McLab;
  count: number;
}

const toHex = ([r, g, b]: [number, number, number]): string =>
  `#${[r, g, b].map((value) => value.toString(16).padStart(2, '0')).join('')}`.toUpperCase();

/** As cores distintas dos pixels que contam (opacos e não quase brancos), com quantos pixels cada uma tem, da mais comum à menos. */
function distinctColors(
  pixels: SpotLogoPixels,
): Array<{ rgb: [number, number, number]; count: number }> {
  const counts = new Map<number, number>();
  for (let at = 0; at + 3 < pixels.data.length; at += 4) {
    const [r, g, b, a] = [
      pixels.data[at],
      pixels.data[at + 1],
      pixels.data[at + 2],
      pixels.data[at + 3],
    ];
    if (a < ALPHA_MIN || (r > NEAR_WHITE && g > NEAR_WHITE && b > NEAR_WHITE)) continue;
    const key = (r << 16) | (g << 8) | b;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts]
    .map(([key, count]) => ({
      rgb: [key >> 16, (key >> 8) & 255, key & 255] as [number, number, number],
      count,
    }))
    .sort((a, b) => b.count - a.count);
}

/** Junta as cores parecidas: cada cor entra no primeiro grupo cujo representante está a menos de 12 de ΔE; a mais comum de cada grupo (a primeira a chegar, pela ordem) é o representante. */
function clusterColors(colors: ReturnType<typeof distinctColors>): Cluster[] {
  const clusters: Cluster[] = [];
  for (const color of colors) {
    const lab = rgbToLab(...color.rgb);
    const near = clusters.find((cluster) => deltaE76(cluster.lab, lab) < SAME_COLOR_DISTANCE);
    if (near) near.count += color.count;
    else clusters.push({ rgb: color.rgb, lab, count: color.count });
  }
  return clusters;
}

/** O nome com " do logo"; do segundo nome igual em diante vem o número (" 2", " 3"). */
function namedColors(clusters: Cluster[]): SpotLogoColor[] {
  const seen = new Map<string, number>();
  return clusters.map((cluster) => {
    const base = `${logoColorName(...cluster.rgb)} do logo`;
    const nth = (seen.get(base) ?? 0) + 1;
    seen.set(base, nth);
    return { name: nth === 1 ? base : `${base} ${nth}`, color: toHex(cluster.rgb) };
  });
}

/**
 * Até 3 cores do logo (D-3), da maior área para a menor: ignora pixels transparentes (alfa < 128) e quase brancos,
 * junta cores parecidas (ΔE76 < 12) e guarda só os grupos com pelo menos 5 % dos pixels que sobram. A cor de cada grupo
 * é a mais frequente dentro dele, então um logo de cores chapadas devolve o hex exato das cores.
 */
export function logoColorsOf(pixels: SpotLogoPixels): SpotLogoColor[] {
  const colors = distinctColors(pixels);
  const total = colors.reduce((sum, color) => sum + color.count, 0);
  if (total === 0) return [];
  const kept = clusterColors(colors)
    .filter((cluster) => cluster.count / total >= MIN_SHARE)
    .sort((a, b) => b.count - a.count)
    .slice(0, MAX_COLORS);
  return namedColors(kept);
}
