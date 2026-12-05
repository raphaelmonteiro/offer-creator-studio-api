import { NotFoundException } from '@nestjs/common';
import { composeBlock, composeDescriptorFixture } from '../domain/spot-compose-descriptor.testutil';
import { composedSpotDocument } from '../domain/spot-composed-document.testutil';
import { SpotRuleError } from '../domain/spot-errors';
import { composedPng } from './spot-composed-art.testutil';
import {
  changedDescriptor,
  macaroniAt,
  refusedWith,
  UPLOAD_USER,
  uploaded,
  uploadRequest,
  uploadWorld,
} from './spot-composed-art-upload.testutil';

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

  it('erro da avaliação: segue como veio', async () => {
    const world = uploadWorld();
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
