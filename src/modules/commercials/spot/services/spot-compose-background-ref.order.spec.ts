import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { composeBlock, composeDescriptorFixture } from '../domain/spot-compose-descriptor.testutil';
import type { CreateSpotComposeDraftDto } from '../dto/spot-compose-draft.dto';
import { asDescriptorDto } from '../dto/spot-compose-dto.testutil';
import { McSpotComposeBackground } from '../entities/mc-spot-compose-background.entity';
import type { SpotBackgroundFilesService } from './spot-background-files.service';
import { SpotComposeBackgroundRefCheck } from './spot-compose-background-ref.check';
import { validateBody } from './spot-compose-draft-save.testutil';
import { composeWorld, createBody, httpFailure, USER } from './spot-compose-draft.testutil';

const asDto = (body: ReturnType<typeof createBody>): CreateSpotComposeDraftDto =>
  ({ ...body, document: asDescriptorDto(body.document) }) as CreateSpotComposeDraftDto;

/** Um mundo do rascunho com a checagem real do fundo gerado; `rows` é a tabela de gerações (começa vazia). */
function worldWithBackgrounds() {
  const rows: McSpotComposeBackground[] = [];
  const dataSource = {
    getRepository: () => ({
      find: async ({ where }: { where: { draftId: string; id: { value: string[] } } }) =>
        rows.filter((row) => row.draftId === where.draftId && where.id.value.includes(row.id)),
    }),
  } as unknown as DataSource;
  const files = { exists: async () => false } as unknown as SpotBackgroundFilesService;
  const world = composeWorld({ checks: [new SpotComposeBackgroundRefCheck(dataSource, files)] });
  return { world, rows };
}

/** O corpo de criar com o fundo dado e os ids gerados. */
function bodyWith(fill: unknown, generated: string[]) {
  const document = composeDescriptorFixture();
  const background = composeBlock(document, 'background');
  background.fill = fill as never;
  background.ai.generatedIds = generated;
  return createBody({ document });
}
const ids = (n: number) => Array.from({ length: n }, () => randomUUID());

describe('fundo gerado nas referências do rascunho (58)', () => {
  it('criar com um id gerado que não existe: 404 SPOT_COMPOSE_BACKGROUND_NOT_FOUND com o id e o bloco, sem criar', async () => {
    const { world } = worldWithBackgrounds();
    const [id] = ids(1);

    const failure = await httpFailure(
      world.service.create(USER, asDto(bodyWith({ kind: 'ai', imageId: id }, [id])), world.config),
    );

    expect(failure).toMatchObject({
      status: 404,
      body: {
        code: 'SPOT_COMPOSE_BACKGROUND_NOT_FOUND',
        message: 'Fundo gerado não encontrado',
        details: { backgroundId: id },
      },
    });
    expect(world.drafts).toHaveLength(0);
  });

  it('5 ids gerados com o limite em 4: 422 SPOT_COMPOSE_BACKGROUNDS_LIMIT vem antes do 404 do fundo', async () => {
    const { world } = worldWithBackgrounds();

    const failure = await httpFailure(
      world.service.create(
        USER,
        asDto(bodyWith({ kind: 'solid', color: '#FFFFFF' }, ids(5))),
        world.config,
      ),
    );

    expect(failure).toMatchObject({
      status: 422,
      body: { code: 'SPOT_COMPOSE_BACKGROUNDS_LIMIT', details: { max: 4, count: 5 } },
    });
  });

  it('validate sem rascunho: todo id gerado é 404, mesmo que exista como geração de outro rascunho', async () => {
    const { world, rows } = worldWithBackgrounds();
    const [id] = ids(1);
    rows.push({
      id,
      draftId: randomUUID(),
      userId: USER,
      status: 'ready',
    } as McSpotComposeBackground);

    const failure = await httpFailure(
      world.service.validate(
        USER,
        validateBody((document) => {
          composeBlock(document, 'background').ai.generatedIds = [id];
        }),
        world.config,
      ),
    );

    expect(failure).toMatchObject({
      status: 404,
      body: { code: 'SPOT_COMPOSE_BACKGROUND_NOT_FOUND' },
    });
  });

  it('ler o rascunho cujo fundo em uso sumiu: pendência SPOT_COMPOSE_BACKGROUND_GONE que bloqueia, sem 404', async () => {
    const { world } = worldWithBackgrounds();
    const { state } = await world.service.create(USER, asDto(createBody()), world.config);
    const [id] = ids(1);
    const stored = composeDescriptorFixture();
    composeBlock(stored, 'background').fill = { kind: 'ai', imageId: id } as never;
    world.drafts[0].document = stored;

    const reopened = await world.service.get(USER, state.draft.id, world.config);

    expect(reopened.issues).toEqual([
      expect.objectContaining({
        code: 'SPOT_COMPOSE_BACKGROUND_GONE',
        part: 1,
        field: 'fill',
        blocksCreate: true,
      }),
    ]);
    expect(reopened.canCreate).toBe(false);
  });
});
