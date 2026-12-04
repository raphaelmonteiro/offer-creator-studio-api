import { IsNull, LessThan, MoreThan } from 'typeorm';
import { matchesWhere } from './typeorm-where.testutil';

describe('matchesWhere', () => {
  const row = {
    id: 'a',
    status: 'generating',
    imageUrl: null,
    createdAt: new Date('2026-12-04T10:00:00Z'),
  };

  it('igualdade por campo: todos os campos do where têm de bater', () => {
    expect(matchesWhere(row, { id: 'a', status: 'generating' })).toBe(true);
    expect(matchesWhere(row, { id: 'a', status: 'ready' })).toBe(false);
  });

  it('IsNull casa o campo nulo ou ausente e não casa o preenchido', () => {
    expect(matchesWhere(row, { imageUrl: IsNull() })).toBe(true);
    expect(matchesWhere(row, { missing: IsNull() })).toBe(true);
    expect(matchesWhere(row, { id: IsNull() })).toBe(false);
  });

  it('LessThan casa só a data estritamente menor', () => {
    expect(matchesWhere(row, { createdAt: LessThan(new Date('2026-12-04T10:00:01Z')) })).toBe(true);
    expect(matchesWhere(row, { createdAt: LessThan(new Date('2026-12-04T10:00:00Z')) })).toBe(
      false,
    );
  });

  it('operador que o ajudante não trata não casa com nada', () => {
    expect(matchesWhere(row, { createdAt: MoreThan(new Date('2026-12-04T09:00:00Z')) })).toBe(
      false,
    );
  });
});
