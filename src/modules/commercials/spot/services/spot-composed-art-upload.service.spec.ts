import { createHash } from 'crypto';
import { composeBlock, composeDescriptorFixture } from '../domain/spot-compose-descriptor.testutil';
import { composedSpotDocument } from '../domain/spot-composed-document.testutil';
import { composeDescriptorHash } from '../domain/spot-compose-descriptor-hash';
import type { SpotComposedUploadMeta } from '../domain/spot-composed-upload-meta';
import { frontPlane } from './spot-composed-art.testutil';
import {
  changedDescriptor,
  macaroniAt,
  refusedWith,
  UPLOAD_CONFIG,
  UPLOAD_SPOT,
  UPLOAD_USER,
  uploaded,
  uploadRequest,
  uploadWorld,
} from './spot-composed-art-upload.testutil';

describe('SpotComposedArtUploadService: a arte recapturada (D-19)', () => {
  it('preço de um card falado: devolve o uploadId, o card do macarrão e spoken true; grava as linhas da arte', async () => {
    const world = uploadWorld();
    const next = macaroniAt('3,99');

    const result = await uploaded(world, await uploadRequest(next));

    const cardId = composeBlock(next, 'offers').cards[1].id;
    expect(result).toEqual({ uploadId: expect.any(String), cardId, spoken: true });
    expect(world.inserted).toHaveLength(1);
    expect(world.inserted[0]).toMatchObject({
      id: result.uploadId,
      userId: UPLOAD_USER,
      kind: 'video_art',
      origin: 'imported',
      status: 'ready',
    });
  });

  it('preço de um card só na tela: spoken false', async () => {
    const world = uploadWorld();
    const next = changedDescriptor((d) => (composeBlock(d, 'offers').cards[5].price = '13,90'));

    const result = await uploaded(world, await uploadRequest(next));

    expect(result).toMatchObject({
      cardId: composeBlock(next, 'offers').cards[5].id,
      spoken: false,
    });
  });

  it('o metadado do plano de trás guarda o descritor novo, o hash, o card, os planos e o uso único em aberto', async () => {
    const world = uploadWorld();
    const next = macaroniAt('3,99');
    const request = await uploadRequest(next);

    const { uploadId, cardId } = await uploaded(world, request);

    const meta = (world.inserted[0].metadata as { composedUpload: SpotComposedUploadMeta })
      .composedUpload;
    expect(meta).toEqual({
      spotId: UPLOAD_SPOT,
      cardId,
      spoken: true,
      descriptor: next,
      descriptorHash: composeDescriptorHash(next),
      backAssetId: uploadId,
      foregroundAssetId: null,
      flatAssetId: uploadId,
      flatHash: createHash('sha256').update(request.art).digest('hex'),
      usedAt: null,
    });
    expect(world.inserted[0].metadata).toMatchObject({
      composedDraftId: composedSpotDocument().art['composed'].draftId,
      composedDescriptorHash: composeDescriptorHash(next),
    });
  });

  it('o descritor guardado é o normalizado: o preço "3.99" e o texto com espaço sobrando saem como a 56 grava', async () => {
    const world = uploadWorld();
    const sent = macaroniAt('3.99');
    composeBlock(sent, 'offers').cards[1].name = '  Macarrão Espaguete 500g ';
    const request = await uploadRequest(sent);

    await uploaded(world, request);

    const stored = (world.inserted[0].metadata as { composedUpload: SpotComposedUploadMeta })
      .composedUpload.descriptor;
    expect(composeBlock(stored, 'offers').cards[1]).toMatchObject({
      name: 'Macarrão Espaguete 500g',
      price: '3,99',
    });
  });

  it('com o plano da frente (blocos na frente do personagem): grava os três planos e as três linhas, e o metadado aponta o da frente e o achatado', async () => {
    const base = changedDescriptor((d) => (composeBlock(d, 'character').z = 1.5));
    const world = uploadWorld({ document: composedSpotDocument(base) });
    const next = structuredClone(base);
    composeBlock(next, 'offers').cards[1].price = '3,99';
    const request = await uploadRequest(next, {
      foreground: await frontPlane('9:16', [{ x: 100, y: 400, w: 50, h: 50, color: '#FFFFFF' }]),
    });

    const { uploadId } = await uploaded(world, request);

    expect(world.storage.saveFile).toHaveBeenCalledTimes(3);
    expect(world.inserted).toHaveLength(3);
    const byPlane = (plane: string) =>
      world.inserted.find(
        (row) => (row.metadata as { composedPlane: string }).composedPlane === plane,
      );
    const meta = (byPlane('back').metadata as { composedUpload: SpotComposedUploadMeta })
      .composedUpload;
    expect(byPlane('back').id).toBe(uploadId);
    expect(meta.foregroundAssetId).toBe(byPlane('front').id);
    expect(meta.flatAssetId).toBe(byPlane('flat').id);
    expect(byPlane('front').metadata).not.toHaveProperty('composedUpload');
  });

  it('blocos na frente do personagem e sem o plano da frente: 422 SPOT_COMPOSE_ART_MISMATCH, como na criação', async () => {
    const base = changedDescriptor((d) => (composeBlock(d, 'character').z = 1.5));
    const world = uploadWorld({ document: composedSpotDocument(base) });
    const next = structuredClone(base);
    composeBlock(next, 'offers').cards[1].price = '3,99';

    const refusal = await refusedWith(uploaded(world, await uploadRequest(next)));

    expect(refusal).toMatchObject({
      status: 422,
      code: 'SPOT_COMPOSE_ART_MISMATCH',
      message: 'Falta o plano da frente: há blocos na frente do personagem.',
    });
    expect(world.storage.saveFile).not.toHaveBeenCalled();
  });

  it('plano da frente que a peça não pede: 422 SPOT_COMPOSE_ART_MISMATCH', async () => {
    const world = uploadWorld();
    const request = await uploadRequest(macaroniAt('3,99'), {
      foreground: await frontPlane('9:16', [{ x: 0, y: 0, w: 10, h: 10, color: '#FFFFFF' }]),
    });

    const refusal = await refusedWith(uploaded(world, request));

    expect(refusal).toMatchObject({
      status: 422,
      code: 'SPOT_COMPOSE_ART_MISMATCH',
      message: 'A peça não tem blocos na frente do personagem; envie só a arte.',
    });
    expect(world.storage.saveFile).not.toHaveBeenCalled();
  });

  it('a base é o descritor da versão corrente: o preço que a versão corrente já tem é "nada mudou"', async () => {
    const current = macaroniAt('3,99');
    const world = uploadWorld({ document: composedSpotDocument(current) });

    const refusal = await refusedWith(uploaded(world, await uploadRequest(macaroniAt('3,99'))));

    expect(refusal).toMatchObject({
      status: 422,
      code: 'SPOT_OFFER_UNCHANGED',
      message: 'Nada mudou na peça. Mude o nome, os preços ou a unidade de um card.',
    });
  });

  it('a regra da 56 vê o descritor normalizado, o usuário do token e o descritor atual como o salvo, e nenhuma checagem de referência roda (sem rascunho)', async () => {
    const world = uploadWorld();

    await uploaded(world, await uploadRequest(macaroniAt('3.99')));

    expect(world.evaluation.assertRules).toHaveBeenCalledTimes(1);
    const [input] = world.evaluation.assertRules.mock.calls[0] as unknown as [
      Record<string, unknown>,
    ];
    expect(input).toMatchObject({
      userId: UPLOAD_USER,
      config: UPLOAD_CONFIG,
      saved: composeDescriptorFixture(),
    });
    expect(input).not.toHaveProperty('draftId');
    expect(composeBlock(input.document as never, 'offers').cards[1].price).toBe('3,99');
  });

  it('cada pedido válido gera um uploadId novo e as suas linhas (a repetição não reaproveita nem apaga a anterior)', async () => {
    const world = uploadWorld();
    const request = await uploadRequest(macaroniAt('3,99'));

    const first = await uploaded(world, request);
    const second = await uploaded(world, request);

    expect(second.uploadId).not.toBe(first.uploadId);
    expect(world.inserted.map((row) => row.id)).toEqual([first.uploadId, second.uploadId]);
    expect(world.files.remove).not.toHaveBeenCalled();
  });
});
