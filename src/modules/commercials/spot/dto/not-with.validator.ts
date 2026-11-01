import { registerDecorator, ValidationArguments } from 'class-validator';

/** O campo anotado não pode vir junto de nenhum dos `others` (origem exclusiva, 400 com mensagem). */
export function NotWith(...others: string[]): PropertyDecorator {
  return (target, propertyKey) =>
    registerDecorator({
      name: 'notWith',
      target: target.constructor,
      propertyName: String(propertyKey),
      constraints: others,
      validator: {
        validate(value: unknown, args: ValidationArguments): boolean {
          if (value === undefined || value === null) return true;
          const holder = args.object as Record<string, unknown>;
          return args.constraints.every((name: string) => holder[name] === undefined);
        },
        defaultMessage(args: ValidationArguments): string {
          return `${args.property} não pode ser enviado junto de ${args.constraints.join(', ')}`;
        },
      },
    });
}
