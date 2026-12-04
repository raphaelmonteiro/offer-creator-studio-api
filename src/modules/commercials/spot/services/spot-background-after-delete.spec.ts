import { randomUUID } from 'crypto';
import { SpotBackgroundAfterDelete } from './spot-background-after-delete';
import type { SpotBackgroundFilesService } from './spot-background-files.service';
import { SPOT_COMPOSE_PROVIDERS } from './spot-compose.providers';
import { SPOT_COMPOSE_DRAFT_AFTER_DELETE } from './spot-compose-tokens';
import { composeWorld, createBody, USER } from './spot-compose-draft.testutil';
import { asDescriptorDto } from '../dto/spot-compose-dto.testutil';
import type { CreateSpotComposeDraftDto } from '../dto/spot-compose-draft.dto';

describe('SpotBackgroundAfterDelete', () => {
  it('apaga a pasta do rascunho que o DELETE apagou', async () => {
    const files = { removeDraftFolder: jest.fn(async () => undefined) };
    const after = new SpotBackgroundAfterDelete(files as unknown as SpotBackgroundFilesService);
    const world = composeWorld({ afterDelete: [after] });
    const body = createBody();
    const { state } = await world.service.create(
      USER,
      { ...body, document: asDescriptorDto(body.document) } as CreateSpotComposeDraftDto,
      world.config,
    );

    await world.service.remove(USER, state.draft.id);

    expect(files.removeDraftFolder).toHaveBeenCalledTimes(1);
    expect(files.removeDraftFolder).toHaveBeenCalledWith(state.draft.id);
  });

  it('a falha ao apagar a pasta não muda o 200 do DELETE, que devolve o id e apaga a linha', async () => {
    const files = { removeDraftFolder: jest.fn(async () => Promise.reject(new Error('EACCES'))) };
    const after = new SpotBackgroundAfterDelete(files as unknown as SpotBackgroundFilesService);
    const world = composeWorld({ afterDelete: [after] });
    const body = createBody();
    const { state } = await world.service.create(
      USER,
      { ...body, document: asDescriptorDto(body.document) } as CreateSpotComposeDraftDto,
      world.config,
    );

    await expect(world.service.remove(USER, state.draft.id)).resolves.toEqual({
      id: state.draft.id,
    });
    expect(world.drafts).toHaveLength(0);
  });

  it('o rascunho que não é do usuário (404) não toca em pasta nenhuma', async () => {
    const files = { removeDraftFolder: jest.fn(async () => undefined) };
    const world = composeWorld({
      afterDelete: [new SpotBackgroundAfterDelete(files as unknown as SpotBackgroundFilesService)],
    });

    await expect(world.service.remove(USER, randomUUID())).rejects.toBeDefined();
    expect(files.removeDraftFolder).not.toHaveBeenCalled();
  });

  it('o módulo registra o provedor no token da 56', () => {
    const provider = SPOT_COMPOSE_PROVIDERS.find(
      (entry) => 'provide' in entry && entry.provide === SPOT_COMPOSE_DRAFT_AFTER_DELETE,
    ) as { useFactory: (after: SpotBackgroundAfterDelete) => unknown[]; inject: unknown[] };
    const after = new SpotBackgroundAfterDelete({} as SpotBackgroundFilesService);

    expect(provider.inject).toEqual([SpotBackgroundAfterDelete]);
    expect(provider.useFactory(after)).toEqual([after]);
  });
});
