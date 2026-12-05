import { composeBlock, composeDescriptorFixture } from '../domain/spot-compose-descriptor.testutil';
import type { SpotComposeDescriptor } from '../domain/spot-compose-descriptor';
import { composeConfigFixture } from '../domain/spot-compose-rules.testutil';
import { composedSpotDocument } from '../domain/spot-composed-document.testutil';
import type { SpotBackgroundFilesService } from './spot-background-files.service';
import { SpotComposeBackgroundRefCheck } from './spot-compose-background-ref.check';
import { SpotComposeClientRefCheck } from './spot-compose-client-ref.check';
import { SpotComposeEvaluationService } from './spot-compose-evaluation.service';
import { installComposeProbes, probing } from './spot-compose-probes.testutil';
import {
  macaroniAt,
  UPLOAD_SPOT,
  UPLOAD_USER,
  uploadRequest,
  uploadWorld,
} from './spot-composed-art-upload.testutil';
import type { DataSource } from 'typeorm';

const GENERATED = [
  '00000000-0000-4000-8000-0000000000b1',
  '00000000-0000-4000-8000-0000000000b2',
] as const;

/** A peça congelada com fundo gerado em uso e duas tentativas em `ai.generatedIds`. */
function withGeneratedBackground(): SpotComposeDescriptor {
  const descriptor = composeDescriptorFixture();
  const background = composeBlock(descriptor, 'background');
  background.fill = { kind: 'ai', imageId: GENERATED[0] };
  background.ai.generatedIds = [...GENERATED];
  return descriptor;
}

/** O mesmo descritor com só o preço do macarrão trocado. */
function priceChanged(base: SpotComposeDescriptor): SpotComposeDescriptor {
  const next = structuredClone(base);
  composeBlock(next, 'offers').cards[1].price = '3,99';
  return next;
}

/**
 * A avaliação da 56 de verdade, com as checagens de referência reais do fundo gerado e do cliente, sobre um mundo sem
 * rascunho (a rota da arte recapturada não tem rascunho: o `draftId` da peça pode até ter sido apagado) e sem cliente.
 */
function realEvaluation(probe?: string) {
  const dataSource = { getRepository: () => ({ find: async () => [] }) } as unknown as DataSource;
  const files = { exists: async () => false } as unknown as SpotBackgroundFilesService;
  const noClient = { load: async () => ({ client: null }) as never };
  return new SpotComposeEvaluationService(
    [noClient, ...(probe ? [probing(probe)] : [])],
    [new SpotComposeBackgroundRefCheck(dataSource, files), new SpotComposeClientRefCheck()],
  );
}

async function upload(frozen: SpotComposeDescriptor, next: SpotComposeDescriptor, probe?: string) {
  const world = uploadWorld({
    document: composedSpotDocument(frozen),
    evaluation: realEvaluation(probe),
  });
  const request = await uploadRequest(next);
  return world.service.upload(UPLOAD_USER, UPLOAD_SPOT, request, composeConfigFixture());
}

describe('SpotComposedArtUploadService: as referências do descritor não são lidas (62, 1.19)', () => {
  installComposeProbes();

  it('peça com fundo gerado em uso e 2 tentativas: só o preço mudou, a arte sobe (e não 404 SPOT_COMPOSE_BACKGROUND_NOT_FOUND)', async () => {
    const frozen = withGeneratedBackground();

    const result = await upload(frozen, priceChanged(frozen));

    expect(result).toMatchObject({
      cardId: composeBlock(frozen, 'offers').cards[1].id,
      spoken: true,
    });
  });

  it('cliente apagado depois da criação: a mudança de preço sobe (e não 404 do cliente)', async () => {
    const frozen = composeDescriptorFixture();

    const result = await upload(frozen, macaroniAt('3,99'));

    expect(result.spoken).toBe(true);
  });

  it('as regras da 56 seguem rodando sobre o descritor novo: uma que recusa dá o 422 dela', async () => {
    const frozen = composeDescriptorFixture();

    await expect(upload(frozen, macaroniAt('3,99'), 'recusa')).rejects.toMatchObject({
      status: 422,
      response: { code: 'TEST_PROBE_RULE' },
    });
  });
});
