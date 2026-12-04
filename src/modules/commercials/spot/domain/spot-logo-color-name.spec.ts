import { logoColorName } from './spot-logo-color-name';

const rgb = (hex: string): [number, number, number] => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
];

describe('logoColorName', () => {
  it.each([
    ['#166534', 'Verde'],
    ['#4ADE80', 'Verde'],
    ['#D7261E', 'Vermelho'],
    ['#E11D48', 'Vermelho'],
    ['#F97316', 'Laranja'],
    ['#FACC15', 'Amarelo'],
    ['#1D4ED8', 'Azul'],
    ['#38BDF8', 'Azul'],
    ['#7C3AED', 'Roxo'],
    ['#EC4899', 'Rosa'],
    ['#8B4513', 'Marrom'],
    ['#5C4033', 'Marrom'],
    ['#808080', 'Cinza'],
    ['#C0C0C0', 'Cinza'],
    ['#000000', 'Preto'],
    ['#101010', 'Preto'],
    ['#2B2B2B', 'Preto'],
    ['#404040', 'Cinza'],
    ['#F5F5F5', 'Branco'],
  ])('%s é %s', (hex, name) => {
    expect(logoColorName(...rgb(hex))).toBe(name);
  });
});
