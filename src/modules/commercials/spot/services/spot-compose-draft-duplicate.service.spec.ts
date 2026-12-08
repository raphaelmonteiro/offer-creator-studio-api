import { NotFoundException } from '@nestjs/common';
import { composeBlocksOf } from '../domain/spot-compose-blocks-of';
import { clientCardCopy, withClientCard } from '../domain/spot-compose-client-card.testutil';
import { composeDescriptorFixture } from '../domain/spot-compose-descriptor.testutil';
import { McSpotComposeBackground } from '../entities/mc-spot-compose-background.entity';
import { McSpotComposeDraft } from '../entities/mc-spot-compose-draft.entity';
import { SpotComposeDraftDuplicateService } from './spot-compose-draft-duplicate.service';

const source = (withCard = false) => {
  const document = composeDescriptorFixture();
  if (withCard) withClientCard(document);
  const [background] = composeBlocksOf(document, 'background');
  background.fill = { kind: 'ai', imageId: 'bg1' } as typeof background.fill;
  background.ai.generatedIds = ['bg1'];
  return {
    id: 'd1',
    userId: 'u1',
    title: 'Ofertas',
    tier: 'economico',
    preset: 'apresenta',
    format: document.format,
    document,
    spotId: null,
  } as unknown as McSpotComposeDraft;
};

function world(failInsert = false, withCard = false) {
  const original = source(withCard);
  const inserted = new Map<unknown, unknown>();
  const dataSource = {
    getRepository: () => ({
      find: async () => [
        { id: 'bg1', imageUrl: '/u/bg1.png', thumbUrl: '/u/bg1.jpg', parentId: null, actualUsd: 1 },
      ],
    }),
    transaction: async (work: (manager: unknown) => Promise<void>) =>
      work({
        insert: async (entity: unknown, value: unknown) => {
          if (failInsert) throw new Error('banco fora');
          inserted.set(entity, value);
        },
      }),
  };
  const drafts = {
    findOwned: jest.fn(async () => original),
    stateOf: jest.fn(async (draft: McSpotComposeDraft) => ({ draft })),
  };
  const files = {
    exists: jest.fn(async () => true),
    read: jest.fn(async () => Buffer.from('x')),
    save: jest.fn(async (draftId: string, id: string) => ({
      imageUrl: `/u/${draftId}/${id}.png`,
      thumbUrl: `/u/${draftId}/${id}.jpg`,
    })),
    removeDraftFolder: jest.fn(async () => undefined),
  };
  const service = new SpotComposeDraftDuplicateService(
    dataSource as never,
    drafts as never,
    files as never,
  );
  return { service, original, inserted, drafts, files };
}

describe('SpotComposeDraftDuplicateService', () => {
  it('cria o rascunho sem vídeo, com o fundo gerado copiado, de id e arquivo próprios e custo zero', async () => {
    const { service, original, inserted } = world();
    await service.duplicate('u1', 'd1', {} as never);

    const copy = inserted.get(McSpotComposeDraft) as McSpotComposeDraft;
    const [row] = inserted.get(McSpotComposeBackground) as McSpotComposeBackground[];
    expect(copy).toMatchObject({ title: 'Ofertas (cópia)', spotId: null, revision: 1 });
    expect(copy.id).not.toBe(original.id);
    expect(row.id).not.toBe('bg1');
    expect(row).toMatchObject({ draftId: copy.id, estimatedUsd: 0, actualUsd: 0 });
    expect(row.imageUrl).toBe(`/u/${copy.id}/${row.id}.png`);
    expect(composeBlocksOf(copy.document, 'background')[0].ai.generatedIds).toEqual([row.id]);
    expect(composeBlocksOf(original.document, 'background')[0].ai.generatedIds).toEqual(['bg1']);
  });

  it('leva a cópia do card do cliente junto: o rascunho novo tem a mesma style.clientCard, e o original não muda', async () => {
    const { service, original, inserted } = world(false, true);
    await service.duplicate('u1', 'd1', {} as never);

    const copy = inserted.get(McSpotComposeDraft) as McSpotComposeDraft;
    expect(composeBlocksOf(copy.document, 'offers')[0].style.clientCard).toEqual(clientCardCopy());
    expect(composeBlocksOf(original.document, 'offers')[0].style.clientCard).toEqual(
      clientCardCopy(),
    );
  });

  it('rascunho de outro usuário: 404 e nada é copiado', async () => {
    const { service, drafts, files, inserted } = world();
    drafts.findOwned.mockRejectedValueOnce(new NotFoundException());
    await expect(service.duplicate('u2', 'd1', {} as never)).rejects.toThrow(NotFoundException);
    expect(files.save).not.toHaveBeenCalled();
    expect(inserted.size).toBe(0);
  });

  it('falha ao gravar: apaga a pasta dos arquivos já copiados', async () => {
    const { service, files } = world(true);
    await expect(service.duplicate('u1', 'd1', {} as never)).rejects.toThrow('banco fora');
    expect(files.removeDraftFolder).toHaveBeenCalledWith(files.save.mock.calls[0][0]);
  });
});
