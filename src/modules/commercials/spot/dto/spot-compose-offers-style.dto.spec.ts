import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { SpotComposeOffersStyleDto } from './spot-compose-offers-block.dto';

const STYLE = {
  model: 'red_seal',
  cardBg: '#FFFFFF',
  sealBg: '#D7261E',
  priceColor: '#FFE600',
  showOriginalPrice: true,
  showUnit: true,
  showBadge: true,
};

const errorsOf = (extra: object) =>
  validateSync(plainToInstance(SpotComposeOffersStyleDto, { ...STYLE, ...extra }), {
    whitelist: true,
    forbidNonWhitelisted: true,
  });

describe('SpotComposeOffersStyleDto: card transparente', () => {
  it('aceita o estilo sem a marca e com ela ligada', () => {
    expect(errorsOf({})).toEqual([]);
    expect(errorsOf({ cardTransparent: true })).toEqual([]);
  });

  it.each([false, null, 'sim'])('recusa %p', (cardTransparent) => {
    expect(errorsOf({ cardTransparent })).not.toEqual([]);
  });
});
