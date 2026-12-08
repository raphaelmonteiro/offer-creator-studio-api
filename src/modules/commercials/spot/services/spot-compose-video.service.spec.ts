import { composeDescriptorHash } from '../domain/spot-compose-descriptor-hash';
import { SPOT_PIECE_SIZE } from '../domain/spot-piece-layout';
import type { SpotDocument } from '../domain/spot-document';
import { fakeGalleryUrl, httpFailure, USER } from './spot-compose-draft.testutil';
import { validRequest, videoWorld } from './spot-compose-video.testutil';
import { frontPlane } from './spot-composed-art.testutil';
import {
  composeBlock,
  composeDescriptorFixture,
  COMPOSE_IDS,
} from '../domain/spot-compose-descriptor.testutil';
import { clientCardCopy, withClientCard } from '../domain/spot-compose-client-card.testutil';

const config = (world: Awaited<ReturnType<typeof videoWorld>>) => world.config;

describe('Rota de criação do vídeo: criação', () => {
  it('peça pronta com a arte certa, a revisão e o hash do salvo: 201, spot e versão 1 em draft, evento de criação e spotId no rascunho', async () => {
    const world = await videoWorld();

    const result = await world.service.create(
      USER,
      world.id,
      await validRequest(world),
      config(world),
    );

    const [spot] = world.rows.spots;
    const [version] = world.rows.versions;
    expect(result).toEqual({ spotId: spot.id, replayed: false });
    expect(spot).toMatchObject({
      userId: USER,
      title: world.row.title,
      tier: 'economico',
      mode: 'over_art',
      status: 'draft',
      currentVersionId: version.id,
      bibleVersion: 3,
    });
    expect(version).toMatchObject({
      spotId: spot.id,
      version: 1,
      origin: 'create',
      status: 'draft',
      schemaVersion: 3,
    });
    expect(world.rows.events).toEqual([
      expect.objectContaining({
        refKind: 'spot',
        refId: spot.id,
        kind: 'transition',
        fromStatus: null,
        toStatus: 'draft',
        detail: { version: 1, bibleVersion: 3, composedDraftId: world.id },
      }),
    ]);
    expect(world.row.spotId).toBe(spot.id);
  });

  it('o documento da versão 1 é o composto: arte de trás gravada, descritor e hash do rascunho, estimativa 1,34 e 26 s, a ficha fixada e a foto de cada card', async () => {
    const world = await videoWorld();
    await world.service.create(USER, world.id, await validRequest(world), config(world));

    const document = world.rows.versions[0].document as SpotDocument;
    const [back] = world.rows.assets;
    expect(document.art).toMatchObject({
      kind: 'composed',
      assetId: back.id,
      ...SPOT_PIECE_SIZE['9:16'],
      hash: back.contentHash,
      composed: {
        draftId: world.id,
        descriptor: world.row.document,
        descriptorHash: composeDescriptorHash(world.row.document),
        foregroundAssetId: null,
        flatAssetId: back.id,
        estimate: { usd: 1.34, durationS: 26 },
      },
    });
    expect(document.character).toMatchObject({
      kitId: world.row.document.blocks.find((b) => b.type === 'character')?.['kitId'],
      bibleVersion: 3,
      voiceId: 'voz-fazendeiro',
      subject: 'Fazendeiro',
      origin: 'mascot',
    });
    const offers = document.beats.filter((beat) => beat.kind === 'offer');
    expect(offers).toHaveLength(5);
    expect(offers.map((beat) => (beat.snapshot as { imageUrl: string }).imageUrl)).toEqual(
      [1, 2, 3, 4, 5].map((n) => fakeGalleryUrl(COMPOSE_IDS.image(n))),
    );
    expect(world.queries.gallery).toBe(2);
  });

  it('rascunho com a cópia do card do cliente: o descritor congelado e o hash levam a mesma style.clientCard, e mudar o cadastro depois não muda o vídeo', async () => {
    const world = await videoWorld();
    withClientCard(world.row.document);
    const hashWithout = composeDescriptorHash(composeDescriptorFixture());

    await world.service.create(USER, world.id, await validRequest(world), config(world));
    world.clients.set(COMPOSE_IDS.client, {
      id: COMPOSE_IDS.client,
      logoUrl: null,
      cards: [],
    } as never);

    const { composed } = (world.rows.versions[0].document as SpotDocument).art;
    expect(composeBlock(composed.descriptor, 'offers').style.clientCard).toEqual(clientCardCopy());
    expect(composed.descriptorHash).toBe(composeDescriptorHash(world.row.document));
    expect(composed.descriptorHash).not.toBe(hashWithout);
  });

  it('com bloco na frente do personagem: os três arquivos e as três linhas de animation_assets, o plano da frente com alfa, e o documento aponta para os três', async () => {
    const world = await videoWorld();
    const descriptor = world.row.document;
    composeBlock(descriptor, 'character').z = 1.5;
    world.row.document = descriptor;
    const request = await validRequest(world, {
      foreground: await frontPlane('9:16', [{ x: 120, y: 400, w: 300, h: 200, color: '#FFFFFF' }]),
    });

    await world.service.create(USER, world.id, request, config(world));

    expect(
      world.rows.assets.map((a) => (a.metadata as { composedPlane: string }).composedPlane),
    ).toEqual(['back', 'front', 'flat']);
    expect(world.rows.assets.map((a) => a.hasAlpha)).toEqual([false, true, false]);
    const composed = (world.rows.versions[0].document as SpotDocument).art.composed;
    const [back, front, flat] = world.rows.assets;
    expect(composed).toMatchObject({ foregroundAssetId: front.id, flatAssetId: flat.id });
    expect((world.rows.versions[0].document as SpotDocument).art.assetId).toBe(back.id);
    expect(world.storage.saveFile).toHaveBeenCalledTimes(3);
  });

  it('a transação falha depois de gravar os arquivos (o evento não grava): nenhuma linha fica, o rascunho segue sem spotId e os arquivos são apagados', async () => {
    const world = await videoWorld();
    world.hooks.failAt.event = new Error('banco caiu');

    await expect(
      world.service.create(USER, world.id, await validRequest(world), config(world)),
    ).rejects.toThrow('banco caiu');

    expect(world.rows).toEqual({ spots: [], versions: [], assets: [], events: [] });
    expect(world.row.spotId).toBeNull();
    expect(world.files.remove).toHaveBeenCalledWith([expect.stringContaining('/compose-back-')]);
  });

  it('o rascunho de outro usuário e o que não existe respondem igual: 404 SPOT_COMPOSE_DRAFT_NOT_FOUND, sem gravar', async () => {
    const world = await videoWorld();
    const request = await validRequest(world);

    for (const [user, id] of [
      ['00000000-0000-4000-8000-0000000000a2', world.id],
      [USER, '00000000-0000-4000-8000-0000000000ff'],
    ]) {
      const refused = await httpFailure(world.service.create(user, id, request, config(world)));
      expect(refused.status).toBe(404);
      expect(refused.body.code).toBe('SPOT_COMPOSE_DRAFT_NOT_FOUND');
    }
    expect(world.rows.spots).toEqual([]);
    expect(world.storage.saveFile).not.toHaveBeenCalled();
  });
});

describe('Criação idempotente', () => {
  it('rascunho que já tem spotId: 200 com o mesmo spotId e replayed, sem ler os arquivos nem conferir revisão ou hash', async () => {
    const world = await videoWorld();
    const created = await world.service.create(
      USER,
      world.id,
      await validRequest(world),
      config(world),
    );

    const again = await world.service.create(
      USER,
      world.id,
      await validRequest(world, {
        art: Buffer.from('não é uma imagem'),
        expectedRevision: 99,
        descriptorHash: 'f'.repeat(64),
      }),
      config(world),
    );

    expect(again).toEqual({ spotId: created.spotId, replayed: true });
    expect(world.rows.spots).toHaveLength(1);
    expect(world.storage.saveFile).toHaveBeenCalledTimes(1);
  });

  it('dois pedidos ao mesmo tempo: um 201 e o outro 200 com o mesmo spotId, um spot só, uma gravação de arte e um evento', async () => {
    const world = await videoWorld();
    const request = await validRequest(world);

    const results = await Promise.all([
      world.service.create(USER, world.id, request, config(world)),
      world.service.create(USER, world.id, request, config(world)),
    ]);

    expect(results.map((r) => r.replayed).sort()).toEqual([false, true]);
    expect(results[0].spotId).toBe(results[1].spotId);
    expect(world.rows.spots).toHaveLength(1);
    expect(world.rows.versions).toHaveLength(1);
    expect(world.rows.events).toHaveLength(1);
    expect(world.storage.saveFile).toHaveBeenCalledTimes(1);
  });

  it('a primeira transação cai e a segunda, que esperava a trava, cria o spot (a trava sai com a falha)', async () => {
    const world = await videoWorld();
    const request = await validRequest(world);
    world.hooks.failAt.event = new Error('banco caiu');
    const first = world.service.create(USER, world.id, request, config(world));
    const second = world.service.create(USER, world.id, request, config(world));
    await expect(first).rejects.toThrow('banco caiu');
    world.hooks.failAt.event = undefined;

    await expect(second).resolves.toEqual({ spotId: expect.any(String), replayed: false });

    expect(world.rows.spots).toHaveLength(1);
  });
});
