import { randomUUID } from 'crypto';
import type { SpotTier } from '../entities/mc-spot.entity';
import type { SpotPreset } from './spot-document';
import { SPOT_COMPOSE_SCHEMA_VERSION, SpotComposeDescriptor } from './spot-compose-descriptor';
import { SPOT_COMPOSE_DEFAULT_FORMAT } from './spot-compose-limits';

/** A qualidade e o gesto de um rascunho criado sem eles, e os que o `validate` (sem os dois no corpo) assume (D-22, PV-9). */
export const SPOT_COMPOSE_DEFAULT_TIER: SpotTier = 'economico';
export const SPOT_COMPOSE_DEFAULT_PRESET: SpotPreset = 'apresenta';

/** O título de um rascunho criado sem `title`. */
export const SPOT_COMPOSE_DEFAULT_TITLE = 'Peça sem título';

/**
 * A peça nova (D-13, decisão (a)): 9:16, arranjo "Em branco", só o fundo em cor sólida #FFFFFF, sem cliente e com a
 * fala vazia (`suggested`: nada foi digitado pelo operador). O único id gerado é o do bloco de fundo.
 */
export function newComposeDescriptor(newId: () => string = randomUUID): SpotComposeDescriptor {
  return {
    schemaVersion: SPOT_COMPOSE_SCHEMA_VERSION,
    format: SPOT_COMPOSE_DEFAULT_FORMAT,
    clientId: null,
    arrangement: 'blank',
    speech: {
      opening: { text: '', source: 'suggested' },
      closing: { text: '', source: 'suggested' },
    },
    blocks: [
      {
        id: newId(),
        type: 'background',
        rect: { x: 0, y: 0, w: 1, h: 1 },
        z: 0,
        visible: true,
        fill: { kind: 'solid', color: '#FFFFFF' },
        ai: { prompt: '', generatedIds: [] },
      },
    ],
  };
}
