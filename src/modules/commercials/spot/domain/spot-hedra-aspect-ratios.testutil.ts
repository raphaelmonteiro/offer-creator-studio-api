import { defaultSpotEngines } from './spot-engines';

/** As razões de imagem que a Hedra C3 aceita, lidas do registro de motores (`spot-engines.ts`), para os testes não copiarem a lista. */
export const HEDRA_ASPECT_RATIOS: string[] = defaultSpotEngines().hedra_c3.aspectRatios ?? [];
