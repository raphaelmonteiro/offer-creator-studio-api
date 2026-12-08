import { registerDecorator, ValidationArguments } from 'class-validator';

/** O que há de errado na primeira entrada fora da regra (`placed.<k>.index ...`), ou `null` se a lista está certa. */
function problemOf(placed: unknown, count: unknown): string | null {
  if (!Array.isArray(placed) || typeof count !== 'number' || !Number.isInteger(count)) return null;
  let previous = -1;
  for (const [position, entry] of placed.entries()) {
    const index = (entry as { index?: unknown } | null)?.index;
    // O que não é inteiro é recusado pelas regras da própria entrada (`placed.<k>.index`).
    if (typeof index !== 'number' || !Number.isInteger(index)) continue;
    if (index <= previous) {
      return `placed.${position}.index precisa ser maior que o da cópia anterior (a lista vai em ordem crescente, sem repetir)`;
    }
    if (index >= count) {
      return `placed.${position}.index precisa ser menor que count (${count}): a cópia ${index + 1} não existe`;
    }
    previous = index;
  }
  return null;
}

/**
 * A lista `placed` de `imageCopies`: `index` estritamente crescente e sempre menor que `count`. A mensagem começa pelo
 * caminho da entrada (`placed.<k>.index`), para o 400 apontar a cópia. Lista que não é lista e `count` que não é inteiro
 * ficam para as outras regras.
 */
export function PlacedCopiesInOrder(): PropertyDecorator {
  return (target, propertyKey) =>
    registerDecorator({
      name: 'placedCopiesInOrder',
      target: target.constructor,
      propertyName: String(propertyKey),
      validator: {
        validate(placed: unknown, args: ValidationArguments): boolean {
          return problemOf(placed, (args.object as { count?: unknown }).count) === null;
        },
        defaultMessage(args: ValidationArguments): string {
          return (
            problemOf(args.value, (args.object as { count?: unknown }).count) ?? 'placed inválido'
          );
        },
      },
    });
}
