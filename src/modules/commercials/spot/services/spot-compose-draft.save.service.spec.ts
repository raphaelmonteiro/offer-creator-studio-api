import { randomUUID } from 'crypto';
import { SpotComposeDescriptor } from '../domain/spot-compose-descriptor';
import {
  COMPOSE_IDS,
  composeBlock,
  composeDescriptorFixture,
} from '../domain/spot-compose-descriptor.testutil';
import { composeConfigFixture } from '../domain/spot-compose-rules.testutil';
import { CreateSpotComposeDraftDto, SaveSpotComposeDraftDto } from '../dto/spot-compose-draft.dto';
import { asDescriptorDto, throughPipe } from '../dto/spot-compose-dto.testutil';
import { McSpotComposeDraft } from '../entities/mc-spot-compose-draft.entity';
import { composeWorld, httpFailure, OTHER_USER, USER } from './spot-compose-draft.testutil';

const codes = (state: { issues: Array<{ code: string }> }) =>
  state.issues.map((issue) => issue.code);

/** O corpo do `PUT` como o pipe o entrega: o rascunho inteiro, com o descritor em instâncias dos DTOs. */
function saveBody(over: Record<string, unknown> = {}, edit?: (d: SpotComposeDescriptor) => void) {
  const document = composeDescriptorFixture();
  edit?.(document);
  return {
    mutationId: randomUUID(),
    expectedRevision: 1,
    title: 'Ofertas da semana 49',
    tier: 'economico',
    preset: 'apresenta',
    ...over,
    document: asDescriptorDto(document),
  } as SaveSpotComposeDraftDto;
}

async function worldWithDraft(revision = 1) {
  const world = composeWorld();
  const created = await world.service.create(
    USER,
    {
      creationKey: randomUUID(),
      document: asDescriptorDto(composeDescriptorFixture()),
    } as CreateSpotComposeDraftDto,
    world.config,
  );
  const row = world.drafts[0];
  row.revision = revision;
  return { ...world, row, id: created.state.draft.id };
}

describe('SpotComposeDraftSaveService.save', () => {
  afterEach(() => jest.useRealTimers());

  it('salvo às 14:32 na revisão certa: grava, sobe a revisão e o savedAt, e devolve as pendências', async () => {
    jest.useFakeTimers({ now: new Date('2026-12-03T14:32:00Z') });
    const { saver, row, id, config } = await worldWithDraft(3);
    const body = saveBody({ expectedRevision: 3, title: '  Nova semana  ' }, (d) => {
      composeBlock(d, 'offers').cards.forEach((card) => (card.spokenOrder = null));
    });

    const result = await saver.save(USER, id, body, config);

    expect(result).toMatchObject({ replayed: false, canCreate: false });
    expect(codes(result)).toEqual(['SPOT_COMPOSE_SPOKEN_OFFER_MISSING']);
    expect(result.draft).toMatchObject({
      revision: 4,
      title: 'Nova semana',
      lastMutationId: body.mutationId,
    });
    expect(result.draft.updatedAt).toEqual(new Date('2026-12-03T14:32:00Z'));
    expect(row).toMatchObject({
      revision: 4,
      title: 'Nova semana',
      lastMutationId: body.mutationId,
    });
    expect(composeBlock(row.document, 'offers').cards[0].spokenOrder).toBeNull();
    expect(row.updatedAt).toEqual(new Date('2026-12-03T14:32:00Z'));
  });

  it('o formato do descritor vai para a coluna format', async () => {
    const { saver, row, id, config } = await worldWithDraft();

    await saver.save(
      USER,
      id,
      saveBody({}, (d) => (d.format = '4:5')),
      config,
    );

    expect(row.format).toBe('4:5');
  });

  it('troca a qualidade e o gesto, e a pendência da qualidade indisponível some', async () => {
    const { saver, row, id } = await worldWithDraft();
    const config = composeConfigFixture({
      tiers: [
        { id: 'economico', available: true, modes: ['over_art'] },
        { id: 'premium', available: false, modes: ['over_art'] },
      ],
    });
    const premium = await saver.save(
      USER,
      id,
      saveBody({ tier: 'premium', preset: 'aponta' }),
      config,
    );
    expect(row).toMatchObject({ tier: 'premium', preset: 'aponta', revision: 2 });
    expect(codes(premium)).toEqual(['SPOT_COMPOSE_TIER_UNAVAILABLE']);

    const back = await saver.save(
      USER,
      id,
      saveBody({ expectedRevision: 2, tier: 'economico', preset: 'comemora' }),
      config,
    );

    expect(row).toMatchObject({ tier: 'economico', preset: 'comemora', revision: 3 });
    expect(back.issues).toEqual([]);
  });

  describe('duas abas e reenvio', () => {
    it('revisão velha: 409 REVISION_CONFLICT com a revisão de agora, e nada muda', async () => {
      const { saver, row, id, config } = await worldWithDraft(4);
      const before = JSON.stringify(row);

      const failure = await httpFailure(
        saver.save(USER, id, saveBody({ expectedRevision: 3, title: 'Outra aba' }), config),
      );

      expect(failure).toMatchObject({
        status: 409,
        body: { code: 'REVISION_CONFLICT', details: { currentRevision: 4 } },
      });
      expect(JSON.stringify(row)).toBe(before);
    });

    it('reenvio do mesmo mutationId depois da gravação aceita: 200 replayed, mesma revisão, sem gravar de novo', async () => {
      const { saver, drafts, id, config, dataSource } = await worldWithDraft(3);
      const body = saveBody({ expectedRevision: 3 });
      const first = await saver.save(USER, id, body, config);
      const update = jest.spyOn(dataSource.getRepository(McSpotComposeDraft), 'update');
      const savedAt = drafts[0].updatedAt;

      const again = await saver.save(USER, id, body, config);

      expect([first.replayed, again.replayed]).toEqual([false, true]);
      expect(again.draft.revision).toBe(4);
      expect(again.draft.updatedAt).toBe(savedAt);
      expect(update).not.toHaveBeenCalled();
    });

    it('o reenvio com null em qualquer campo obrigatório é 400 antes do serviço, e o rascunho gravado fica como está', async () => {
      const { saver, row, id, config } = await worldWithDraft();
      const body = saveBody();
      await saver.save(USER, id, body, config);
      const saved = JSON.stringify(row);

      for (const field of ['document', 'expectedRevision', 'tier', 'preset']) {
        const plain = JSON.parse(JSON.stringify({ ...body, [field]: null }));
        const result = await throughPipe(SaveSpotComposeDraftDto, plain);
        expect(result.ok).toBe(false);
      }
      expect(JSON.stringify(row)).toBe(saved);
    });

    it('perde a corrida na gravação: 409 com a revisão que a outra aba deixou', async () => {
      const { saver, row, id, config, dataSource } = await worldWithDraft();
      jest
        .spyOn(dataSource.getRepository(McSpotComposeDraft), 'update')
        .mockImplementationOnce(async () => {
          Object.assign(row, { revision: 2, lastMutationId: randomUUID() });
          return { affected: 0 } as never;
        });

      const failure = await httpFailure(saver.save(USER, id, saveBody(), config));

      expect(failure).toMatchObject({
        status: 409,
        body: { code: 'REVISION_CONFLICT', details: { currentRevision: 2 } },
      });
    });

    it('perde a corrida para o mesmo mutationId (duplo envio): responde replayed, sem 409', async () => {
      const { saver, row, id, config, dataSource } = await worldWithDraft();
      const body = saveBody();
      jest
        .spyOn(dataSource.getRepository(McSpotComposeDraft), 'update')
        .mockImplementationOnce(async () => {
          Object.assign(row, { revision: 2, lastMutationId: body.mutationId });
          return { affected: 0 } as never;
        });

      const result = await saver.save(USER, id, body, config);

      expect(result).toMatchObject({ replayed: true });
      expect(result.draft.revision).toBe(2);
    });
  });

  describe('dono e rascunho convertido', () => {
    it('rascunho de outro usuário: 404 SPOT_COMPOSE_DRAFT_NOT_FOUND, e nada muda', async () => {
      const { saver, row, id, config } = await worldWithDraft();
      const before = JSON.stringify(row);

      const failure = await httpFailure(saver.save(OTHER_USER, id, saveBody(), config));

      expect(failure).toMatchObject({
        status: 404,
        body: { code: 'SPOT_COMPOSE_DRAFT_NOT_FOUND' },
      });
      expect(JSON.stringify(row)).toBe(before);
    });

    it('com spotId: 422 SPOT_COMPOSE_DRAFT_CONVERTED com o spotId, e nada muda', async () => {
      const { saver, row, id, config } = await worldWithDraft();
      row.spotId = randomUUID();
      const before = JSON.stringify(row);

      const failure = await httpFailure(saver.save(USER, id, saveBody(), config));

      expect(failure).toMatchObject({
        status: 422,
        body: {
          code: 'SPOT_COMPOSE_DRAFT_CONVERTED',
          message: 'Este rascunho já virou vídeo e não muda mais.',
          details: { spotId: row.spotId },
        },
      });
      expect(JSON.stringify(row)).toBe(before);
    });

    it('virou vídeo entre a conferência e a gravação: a gravação não passa e a resposta é 422 convertido', async () => {
      const { saver, row, id, config, dataSource } = await worldWithDraft();
      const repo = dataSource.getRepository(McSpotComposeDraft);
      const original = repo.update.bind(repo);
      jest.spyOn(repo, 'update').mockImplementationOnce(async (where, patch) => {
        row.spotId = randomUUID();
        return original(where, patch);
      });

      const failure = await httpFailure(
        saver.save(USER, id, saveBody({ title: 'Tarde demais' }), config),
      );

      expect(failure).toMatchObject({
        status: 422,
        body: { code: 'SPOT_COMPOSE_DRAFT_CONVERTED' },
      });
      expect(row).toMatchObject({ revision: 1, title: 'Peça sem título' });
    });

    it('a ordem: revisão velha vem antes do convertido, e o reenvio vem antes dos dois', async () => {
      const { saver, row, id, config } = await worldWithDraft(2);
      row.spotId = randomUUID();
      const stale = await httpFailure(
        saver.save(USER, id, saveBody({ expectedRevision: 1 }), config),
      );
      expect(stale.status).toBe(409);

      const mutationId = randomUUID();
      row.lastMutationId = mutationId;
      const replay = await saver.save(
        USER,
        id,
        saveBody({ mutationId, expectedRevision: 1 }),
        config,
      );
      expect(replay.replayed).toBe(true);
    });
  });

  describe('ordem das checagens: forma, dono, regras, referências', () => {
    it('estrutura inválida é 400 mesmo no rascunho de outro usuário', async () => {
      const { saver, id, config } = await worldWithDraft();

      const failure = await httpFailure(
        saver.save(
          OTHER_USER,
          id,
          saveBody({}, (d) => (d.blocks[0].visible = false)),
          config,
        ),
      );

      expect(failure).toMatchObject({
        status: 400,
        body: { code: 'SPOT_COMPOSE_DOCUMENT_INVALID' },
      });
    });

    it('regra 422 vem antes da referência 404, e nada é gravado', async () => {
      const { saver, row, id, config, images } = await worldWithDraft();
      images.clear();
      const before = JSON.stringify(row);

      const failure = await httpFailure(
        saver.save(
          USER,
          id,
          saveBody({}, (d) => (composeBlock(d, 'offers').cards[0].price = '0')),
          config,
        ),
      );

      expect(failure).toMatchObject({ status: 422, body: { code: 'SPOT_OFFER_PRICE_UNREADABLE' } });
      expect(JSON.stringify(row)).toBe(before);
    });

    it('foto que não existe: 404 com o código de hoje, e nada é gravado', async () => {
      const { saver, row, id, config, images } = await worldWithDraft();
      images.delete(composeBlock(row.document, 'offers').cards[1].galleryImageId);
      const before = JSON.stringify(row);

      const failure = await httpFailure(saver.save(USER, id, saveBody(), config));

      expect(failure).toMatchObject({
        status: 404,
        body: { code: 'SPOT_GALLERY_IMAGE_NOT_FOUND', details: { elementId: COMPOSE_IDS.card(2) } },
      });
      expect(JSON.stringify(row)).toBe(before);
    });

    it('a regra do descritor vê o salvo: fundo gerado já guardado não conta como novo', async () => {
      const { saver, row, id, config } = await worldWithDraft();
      const ids = Array.from({ length: config.aiBackgroundsMax + 1 }, () => randomUUID());
      const withBackgrounds = (d: SpotComposeDescriptor) =>
        (composeBlock(d, 'background').ai.generatedIds = ids);
      row.document = (() => {
        const saved = composeDescriptorFixture();
        withBackgrounds(saved);
        return saved;
      })();
      // a foto do fundo gerado não é checada na 56; o excesso já estava guardado, então salvar de novo não recusa
      await expect(
        saver.save(USER, id, saveBody({}, withBackgrounds), config),
      ).resolves.toMatchObject({
        replayed: false,
      });
    });
  });
});
