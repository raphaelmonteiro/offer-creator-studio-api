import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { McStorageService } from '../../services/mc-storage.service';
import type { SpotComposedConfig } from '../domain/spot-compose-config';
import { composeBlock, composeDescriptorFixture } from '../domain/spot-compose-descriptor.testutil';
import type { SpotComposeDescriptor } from '../domain/spot-compose-descriptor';
import type { SpotComposedArtRequest } from '../domain/spot-composed-art-body';
import { composedSpotDocument } from '../domain/spot-composed-document.testutil';
import type { SpotDocument } from '../domain/spot-document';
import { McSpot } from '../entities/mc-spot.entity';
import { McSpotVersion } from '../entities/mc-spot-version.entity';
import type { SpotComposeDescriptorDto } from '../dto/spot-compose-descriptor.dto';
import { SpotBackgroundFilesService } from './spot-background-files.service';
import { SpotComposedArtAssetsService } from './spot-composed-art-assets.service';
import { SpotComposedArtUploadService } from './spot-composed-art-upload.service';
import { SpotComposeEvaluationService } from './spot-compose-evaluation.service';
import { backPlane } from './spot-composed-art.testutil';

export const UPLOAD_USER = '00000000-0000-4000-8000-0000000000a1';
export const UPLOAD_SPOT = '00000000-0000-4000-8000-0000000000e1';
const VERSION = '00000000-0000-4000-8000-0000000000f1';

/** O descritor de teste com o que o teste muda; o resultado é o que a tela mandaria como descritor novo. */
export function changedDescriptor(
  change: (descriptor: SpotComposeDescriptor) => void,
): SpotComposeDescriptor {
  const descriptor = composeDescriptorFixture();
  change(descriptor);
  return descriptor;
}

/** O preço do segundo card (o macarrão, falado) trocado: a mudança permitida mais simples. */
export const macaroniAt = (price: string): SpotComposeDescriptor =>
  changedDescriptor((d) => (composeBlock(d, 'offers').cards[1].price = price));

/** O pedido com a arte de trás opaca do formato do descritor de teste. */
export async function uploadRequest(
  descriptor: SpotComposeDescriptor,
  over: Partial<SpotComposedArtRequest> = {},
): Promise<SpotComposedArtRequest> {
  return {
    art: await backPlane('9:16'),
    foreground: null,
    descriptor: structuredClone(descriptor) as unknown as SpotComposeDescriptorDto,
    ...over,
  };
}

interface UploadHooks {
  failInsert?: Error;
}

/** O `DataSource` simulado: lê o spot e a versão corrente e tem uma transação que guarda o que `insert` recebeu, só quando ela termina sem erro. */
function uploadDataSource(
  rows: { spot: { id: string; userId: string }; version: { id: string } },
  inserted: Array<Record<string, unknown>>,
  hooks: UploadHooks,
): DataSource {
  const { spot, version } = rows;
  return {
    getRepository: (entity: unknown) => ({
      findOneBy: async (where: Record<string, string>) => {
        if (entity === McSpot) {
          return where.id === spot.id && where.userId === spot.userId ? spot : null;
        }
        if (entity === McSpotVersion) return where.id === version.id ? version : null;
        throw new Error('entidade inesperada');
      },
    }),
    transaction: async (run: (manager: unknown) => Promise<unknown>) => {
      const pending: Array<Record<string, unknown>> = [];
      const manager = {
        insert: async (_entity: unknown, written: Array<Record<string, unknown>>) => {
          if (hooks.failInsert) throw hooks.failInsert;
          pending.push(...written);
        },
      };
      const result = await run(manager);
      inserted.push(...pending);
      return result;
    },
  } as unknown as DataSource;
}

interface UploadSpotOptions {
  /** O documento da versão corrente (o spot composto do descritor de teste por padrão). */
  document?: SpotDocument;
  /** O dono do spot (`UPLOAD_USER` por padrão). */
  ownerId?: string;
  /** A avaliação da 56 no lugar do `jest.fn` que aceita tudo (a real, para provar o que ela chama). */
  evaluation?: Pick<SpotComposeEvaluationService, 'assertRules'>;
}

/**
 * O serviço da arte recapturada com tudo em memória: o spot e a versão corrente de um `DataSource` simulado, a avaliação
 * da 56 como `jest.fn` (aceita tudo), o serviço da arte real sobre um armazenamento que só devolve a URL e a transação que
 * guarda o que `insert` recebeu (e só quando ela termina sem erro).
 */
export function uploadWorld(options: UploadSpotOptions = {}) {
  const document = options.document ?? composedSpotDocument();
  const spot = {
    id: UPLOAD_SPOT,
    userId: options.ownerId ?? UPLOAD_USER,
    currentVersionId: VERSION,
  };
  const version = { id: VERSION, spotId: UPLOAD_SPOT, version: 2, document };
  const inserted: Array<Record<string, unknown>> = [];
  const hooks: { failInsert?: Error } = {};
  const dataSource = uploadDataSource({ spot, version }, inserted, hooks);
  const evaluation = { assertRules: jest.fn(async () => ({})) };
  const storage = {
    saveFile: jest.fn(async (dir: string, name: string) => `/uploads/${dir}/${name}`),
  };
  const files = { remove: jest.fn(async () => undefined) };
  const art = new SpotComposedArtAssetsService(
    storage as unknown as McStorageService,
    files as unknown as SpotBackgroundFilesService,
  );
  const service = new SpotComposedArtUploadService(
    dataSource,
    (options.evaluation ?? evaluation) as unknown as SpotComposeEvaluationService,
    art,
  );
  return {
    service,
    evaluation,
    storage,
    files,
    inserted,
    hooks,
    art,
    spot,
    version,
    id: randomUUID(),
  };
}

export const UPLOAD_CONFIG = {} as SpotComposedConfig;

/** Sobe a arte recapturada do spot de teste pelo serviço do mundo, com o usuário e a configuração de teste. */
export const uploaded = (
  world: ReturnType<typeof uploadWorld>,
  request: Awaited<ReturnType<typeof uploadRequest>>,
) => world.service.upload(UPLOAD_USER, UPLOAD_SPOT, request, UPLOAD_CONFIG);

/** A recusa HTTP da chamada: o status e o corpo (`code`, `message`); falha se a chamada não for recusada. */
export async function refusedWith(call: Promise<unknown>) {
  try {
    await call;
  } catch (err) {
    const error = err as { getStatus(): number; getResponse(): Record<string, unknown> };
    return { status: error.getStatus(), ...error.getResponse() };
  }
  throw new Error('devia ser recusado');
}
