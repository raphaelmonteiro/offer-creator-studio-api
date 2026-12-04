import { FindOperator } from 'typeorm';

/**
 * Um `where` simples do TypeORM aplicado a uma linha em memória: igualdade por campo, `LessThan` e `IsNull`. Outro
 * operador não casa com nada, para o teste falhar alto em vez de passar com um filtro que ninguém aplicou.
 */
export function matchesWhere(row: object, where: Record<string, unknown>): boolean {
  const fields = row as Record<string, unknown>;
  return Object.entries(where).every(([key, expected]) => {
    if (!(expected instanceof FindOperator)) return fields[key] === expected;
    if (expected.type === 'isNull') return fields[key] == null;
    return expected.type === 'lessThan' && (fields[key] as Date) < (expected.value as Date);
  });
}
