import { createHash } from 'crypto';
import { composeBlock, composeDescriptorFixture } from '../domain/spot-compose-descriptor.testutil';
import { composedSpotDocument } from '../domain/spot-composed-document.testutil';
import { composeDescriptorHash } from '../domain/spot-compose-descriptor-hash';
import { SpotRuleError } from '../domain/spot-errors';
import type { SpotComposedUploadMeta } from '../domain/spot-composed-upload-meta';
import { frontPlane } from './spot-composed-art.testutil';
import {
  changedDescriptor,
  macaroniAt,
  UPLOAD_CONFIG,
  UPLOAD_SPOT,
  UPLOAD_USER,
  uploadRequest,
  uploadWorld,
} from './spot-composed-art-upload.testutil';

async function refusedWith(call: Promise<unknown>) {
  try {
    await call;
  } catch (err) {
    const error = err as { getStatus(): number; getResponse(): Record<string, unknown> };
    return { status: error.getStatus(), ...error.getResponse() };
  }
  throw new Error('devia ser recusado');
}

const uploaded = (
  world: ReturnType<typeof uploadWorld>,
  request: Awaited<ReturnType<typeof uploadRequest>>,
) => world.service.upload(UPLOAD_USER, UPLOAD_SPOT, request, UPLOAD_CONFIG);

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

describe('SpotComposedArtUploadService: as recusas (nada é gravado)', () => {
  const nothingWritten = (world: ReturnType<typeof uploadWorld>) => {
    expect(world.storage.saveFile).not.toHaveBeenCalled();
    expect(world.inserted).toEqual([]);
  };

  it('spot de outro usuário: o 404 de hoje do spot', async () => {
    const world = uploadWorld({ ownerId: '00000000-0000-4000-8000-0000000000b2' });

    const refusal = await refusedWith(uploaded(world, await uploadRequest(macaroniAt('3,99'))));

    expect(refusal).toMatchObject({ status: 404, code: 'SPOT_NOT_FOUND' });
    expect(world.evaluation.assertRules).not.toHaveBeenCalled();
    nothingWritten(world);
  });

  it('spot de outro modo (arte enviada): 422 SPOT_COMPOSED_ONLY com a mensagem da spec, antes das regras da 56', async () => {
    const document = composedSpotDocument();
    document.art.kind = 'upload';
    const world = uploadWorld({ document });

    const refusal = await refusedWith(uploaded(world, await uploadRequest(macaroniAt('3,99'))));

    expect(refusal).toMatchObject({
      status: 422,
      code: 'SPOT_COMPOSED_ONLY',
      message: 'Esta rota é só da peça composta.',
    });
    expect(world.evaluation.assertRules).not.toHaveBeenCalled();
    nothingWritten(world);
  });

  it('estrutura do descritor inválida (dois blocos de ofertas): 400 SPOT_COMPOSE_DOCUMENT_INVALID, antes das regras', async () => {
    const world = uploadWorld();
    const next = macaroniAt('3,99');
    next.blocks.push(structuredClone(composeBlock(next, 'offers')));

    const refusal = await refusedWith(uploaded(world, await uploadRequest(next)));

    expect(refusal).toMatchObject({ status: 400, code: 'SPOT_COMPOSE_DOCUMENT_INVALID' });
    expect(world.evaluation.assertRules).not.toHaveBeenCalled();
    nothingWritten(world);
  });

  it('regra da 56 recusada: o 422 dela segue, antes da conferência da mudança', async () => {
    const world = uploadWorld();
    world.evaluation.assertRules.mockRejectedValueOnce(
      new SpotRuleError('SPOT_COMPOSE_CARD_PRICE_INVALID', 'Preço inválido.'),
    );
    const next = changedDescriptor((d) => {
      composeBlock(d, 'offers').cards[1].price = '3,99';
      d.speech.opening.text = 'Outra abertura!';
    });

    const refusal = await refusedWith(uploaded(world, await uploadRequest(next)));

    expect(refusal).toMatchObject({ status: 422, code: 'SPOT_COMPOSE_CARD_PRICE_INVALID' });
    nothingWritten(world);
  });

  it('referência que sumiu (404 da avaliação): segue como veio', async () => {
    const world = uploadWorld();
    const { NotFoundException } = await import('@nestjs/common');
    world.evaluation.assertRules.mockRejectedValueOnce(
      new NotFoundException({ code: 'GALLERY_IMAGE_NOT_FOUND', message: 'Foto não encontrada.' }),
    );

    const refusal = await refusedWith(uploaded(world, await uploadRequest(macaroniAt('3,99'))));

    expect(refusal).toMatchObject({ status: 404, code: 'GALLERY_IMAGE_NOT_FOUND' });
    nothingWritten(world);
  });

  it('o slogan mudou junto do preço: 422 SPOT_COMPOSED_CHANGE_INVALID com a mensagem da spec, antes da conferência da arte', async () => {
    const world = uploadWorld();
    const next = changedDescriptor((d) => {
      composeBlock(d, 'offers').cards[1].price = '3,99';
      d.speech.opening.text = 'Outra abertura!';
    });

    const refusal = await refusedWith(
      uploaded(world, await uploadRequest(next, { art: Buffer.from('não é png') })),
    );

    expect(refusal).toMatchObject({
      status: 422,
      code: 'SPOT_COMPOSED_CHANGE_INVALID',
      message: 'Só o nome, os preços e a unidade de um card podem mudar aqui.',
    });
    nothingWritten(world);
  });

  it('descritor igual ao atual: 422 SPOT_OFFER_UNCHANGED', async () => {
    const world = uploadWorld();

    const refusal = await refusedWith(
      uploaded(world, await uploadRequest(composeDescriptorFixture())),
    );

    expect(refusal).toMatchObject({ status: 422, code: 'SPOT_OFFER_UNCHANGED' });
    nothingWritten(world);
  });

  it('arte que não é PNG: 400 SPOT_COMPOSE_ART_INVALID', async () => {
    const world = uploadWorld();

    const refusal = await refusedWith(
      uploaded(world, await uploadRequest(macaroniAt('3,99'), { art: Buffer.from('não é png') })),
    );

    expect(refusal).toMatchObject({ status: 400, code: 'SPOT_COMPOSE_ART_INVALID' });
    nothingWritten(world);
  });

  it('arte com parte transparente: 422 SPOT_COMPOSE_ART_MISMATCH, como na criação', async () => {
    const world = uploadWorld();
    const { composedPng } = await import('./spot-composed-art.testutil');

    const refusal = await refusedWith(
      uploaded(
        world,
        await uploadRequest(macaroniAt('3,99'), {
          art: await composedPng('9:16', { color: '#0E7A3B', alpha: 0 }),
        }),
      ),
    );

    expect(refusal).toMatchObject({
      status: 422,
      code: 'SPOT_COMPOSE_ART_MISMATCH',
      message: 'A arte de trás não pode ter partes transparentes.',
    });
    nothingWritten(world);
  });

  it('a transação das linhas falha: os arquivos gravados são apagados e o erro segue', async () => {
    const world = uploadWorld();
    world.hooks.failInsert = new Error('banco fora');

    await expect(uploaded(world, await uploadRequest(macaroniAt('3,99')))).rejects.toThrow(
      'banco fora',
    );

    expect(world.storage.saveFile).toHaveBeenCalledTimes(1);
    expect(world.files.remove).toHaveBeenCalledWith([
      expect.stringContaining(`/uploads/commercials/art/${UPLOAD_USER}/compose-back-`),
    ]);
    expect(world.inserted).toEqual([]);
  });

  it('apagar os arquivos também falha: o erro que chega é o da transação', async () => {
    const world = uploadWorld();
    world.hooks.failInsert = new Error('banco fora');
    world.files.remove.mockRejectedValueOnce(new Error('disco fora'));

    await expect(uploaded(world, await uploadRequest(macaroniAt('3,99')))).rejects.toThrow(
      'banco fora',
    );
  });
});
