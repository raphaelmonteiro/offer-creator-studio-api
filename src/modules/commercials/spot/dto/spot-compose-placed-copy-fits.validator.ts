import { registerDecorator, ValidationArguments } from 'class-validator';

/** O ponto flutuante de `x + w` em passos de 0,5% do card: a soma que passa de 1 por menos que isto vale 1. */
const EDGE_TOLERANCE = 1e-6;

/** A cópia solta cabe na largura do card: `x + w` no máximo 1. Valor que não é número fica para as regras de número. */
export function FitsCardWidth(): PropertyDecorator {
  return (target, propertyKey) =>
    registerDecorator({
      name: 'fitsCardWidth',
      target: target.constructor,
      propertyName: String(propertyKey),
      options: {
        message: '$property não pode passar da borda direita do card (x + w no máximo 1)',
      },
      validator: {
        validate(width: unknown, args: ValidationArguments): boolean {
          const { x } = args.object as { x?: unknown };
          if (typeof width !== 'number' || typeof x !== 'number') return true;
          return x + width <= 1 + EDGE_TOLERANCE;
        },
      },
    });
}
