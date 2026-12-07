import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { SpotComposeCardAdjustDto } from './spot-compose-card-adjust.dto';

const errorsOf = (body: unknown) =>
  validateSync(plainToInstance(SpotComposeCardAdjustDto, body), {
    whitelist: true,
    forbidNonWhitelisted: true,
  });

describe('SpotComposeCardAdjustDto', () => {
  it('aceita selo, nome e foto, e também uma peça só', () => {
    const full = {
      badge: { x: 0.5, y: 0.05, s: 1.2 },
      name: { x: 0.05, y: 0.8, w: 0.9, s: 1.4 },
      photo: { zoom: 1.5, pan: { x: 0.1, y: -0.1 } },
    };

    expect(errorsOf(full)).toEqual([]);
    expect(errorsOf({ badge: { x: 0, y: 0 } })).toEqual([]);
  });

  it('aceita a marca da foto arrastada para fora da área dela', () => {
    const pan = { x: 0.6, y: -0.3, loose: true };

    expect(errorsOf({ photo: { pan } })).toEqual([]);
    expect(errorsOf({ photo: { pan: { ...pan, loose: false } } })).not.toEqual([]);
  });

  it.each([
    ['selo maior que o limite', { badge: { x: 0, y: 0, s: 2 } }],
    ['posição fora do card', { name: { x: 3, y: 0 } }],
    ['zoom abaixo de 1', { photo: { zoom: 0.5 } }],
    ['peça nula', { badge: null }],
    ['campo desconhecido', { preco: { x: 0, y: 0 } }],
  ])('recusa %s', (_case, body) => {
    expect(errorsOf(body)).not.toEqual([]);
  });
});
