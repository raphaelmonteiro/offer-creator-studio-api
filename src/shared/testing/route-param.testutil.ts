import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants';

/** Um parâmetro de rota como o Nest o guarda: a posição na chamada, o nome e os pipes por onde passa. */
export interface RouteParam {
  index: number;
  data: string;
  pipes: unknown[];
}

/**
 * O parâmetro de rota `name` (`@Param('name', ...)`) do método do controller, lido dos metadados do Nest, ou
 * `undefined` quando o método não o declara. Serve ao teste de que a rota põe um pipe no parâmetro, sem subir o app.
 */
export function routeParam(
  controller: abstract new (...args: never[]) => unknown,
  method: string,
  name: string,
): RouteParam | undefined {
  const args = Reflect.getMetadata(ROUTE_ARGS_METADATA, controller, method) as
    | Record<string, RouteParam>
    | undefined;
  return Object.values(args ?? {}).find((arg) => arg.data === name);
}
