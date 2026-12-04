import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { composeBlock, composeDescriptorFixture } from '../domain/spot-compose-descriptor.testutil';
import type { SpotComposeDescriptor } from '../domain/spot-compose-descriptor';
import { McSpotComposeBackground } from '../entities/mc-spot-compose-background.entity';
import type { SpotBackgroundFilesService } from './spot-background-files.service';
import { SpotComposeBackgroundRefCheck } from './spot-compose-background-ref.check';
import { backgroundRow } from './spot-background.testutil';
import { OTHER_USER, USER } from './spot-compose-draft.testutil';

const DRAFT = randomUUID();
const FOREIGN_DRAFT = randomUUID();

/** As gerações de teste, a consulta que as filtra como o `where` do serviço e os arquivos que existem. */
function setup() {
  const rows: McSpotComposeBackground[] = [];
  const present = new Set<string>();
  const find = jest.fn(
    async ({
      where,
    }: {
      where: { draftId: string; userId: string; status: string; id: { value: string[] } };
    }) =>
      rows.filter(
        (row) =>
          row.draftId === where.draftId &&
          row.userId === where.userId &&
          row.status === where.status &&
          where.id.value.includes(row.id),
      ),
  );
  const dataSource = { getRepository: () => ({ find }) } as unknown as DataSource;
  const files = { exists: jest.fn(async (url: string) => present.has(url)) };
  const check = new SpotComposeBackgroundRefCheck(
    dataSource,
    files as unknown as SpotBackgroundFilesService,
  );
  /** Uma geração pronta do rascunho (com o arquivo em disco), ou o que `over` mudar. */
  const generation = (over: Partial<McSpotComposeBackground> = {}) => {
    const row = backgroundRow({
      draftId: DRAFT,
      status: 'ready',
      imageUrl: `/uploads/commercials/spot-compose/${DRAFT}/${randomUUID()}.png`,
      ...over,
    });
    rows.push(row);
    if (row.imageUrl && !over.imageUrl) present.add(row.imageUrl);
    return row;
  };
  return { check, find, files, present, generation };
}

/** O descritor de teste com o fundo `fill` e os `generatedIds` dados. */
function documentWith(fill: unknown, ids: string[]) {
  const document = composeDescriptorFixture();
  const background = composeBlock(document, 'background');
  background.fill = fill as never;
  background.ai.generatedIds = ids;
  return document;
}
const aiFill = (imageId: string) => ({ kind: 'ai', imageId });
const ctx = (document: SpotComposeDescriptor, draftId: string | null = DRAFT) => ({
  userId: USER,
  draftId,
  document,
});
const idsOf = (refs: Array<{ id: string }>) => refs.map((ref) => ref.id);

describe('SpotComposeBackgroundRefCheck', () => {
  it('geração pronta do próprio rascunho, em uso e na lista, com o arquivo em disco: nada falta', async () => {
    const { check, generation } = setup();
    const a = generation();
    const b = generation();

    expect(await check.check(ctx(documentWith(aiFill(a.id), [a.id, b.id])))).toEqual([]);
  });

  it.each<
    [
      string,
      (over: {
        generation: (o?: Partial<McSpotComposeBackground>) => McSpotComposeBackground;
      }) => string,
    ]
  >([
    [
      'pronta de outro rascunho do mesmo usuário',
      ({ generation }) => generation({ draftId: FOREIGN_DRAFT }).id,
    ],
    ['pronta de outro usuário', ({ generation }) => generation({ userId: OTHER_USER }).id],
    [
      'que falhou',
      ({ generation }) => generation({ status: 'failed', failureCode: 'PROVIDER_QUOTA' }).id,
    ],
    ['ainda gerando', ({ generation }) => generation({ status: 'generating' }).id],
    ['que não existe', () => randomUUID()],
  ])('id de geração %s falta, no fundo em uso e na lista', async (_name, make) => {
    const world = setup();
    const id = make(world);

    const inUse = await world.check.check(ctx(documentWith(aiFill(id), [])));
    const listed = await world.check.check(
      ctx(documentWith({ kind: 'solid', color: '#FFFFFF' }, [id])),
    );

    expect(idsOf(inUse)).toEqual([id]);
    expect(idsOf(listed)).toEqual([id]);
  });

  it('o item traz o tipo, o bloco do fundo, nenhum elemento e o 404 do contrato', async () => {
    const { check } = setup();
    const id = randomUUID();

    expect(await check.check(ctx(documentWith(aiFill(id), [])))).toEqual([
      {
        kind: 'background',
        id,
        blockId: composeBlock(composeDescriptorFixture(), 'background').id,
        elementId: null,
        notFound: {
          code: 'SPOT_COMPOSE_BACKGROUND_NOT_FOUND',
          message: 'Fundo gerado não encontrado',
        },
      },
    ]);
  });

  it('o arquivo do fundo em uso sumiu: falta só ele; o arquivo sumido de um id só da lista não é conferido', async () => {
    const { check, generation, present } = setup();
    const inUse = generation();
    const listed = generation();
    present.delete(inUse.imageUrl as string);
    present.delete(listed.imageUrl as string);

    expect(
      idsOf(await check.check(ctx(documentWith(aiFill(inUse.id), [inUse.id, listed.id])))),
    ).toEqual([inUse.id]);
  });

  it('o fundo em uso vem primeiro, depois os ids da lista na ordem do descritor, sem repetir', async () => {
    const { check } = setup();
    const [x, y, z] = [randomUUID(), randomUUID(), randomUUID()];

    expect(idsOf(await check.check(ctx(documentWith(aiFill(y), [x, y, z]))))).toEqual([y, x, z]);
  });

  it('sem rascunho (validate): todo id gerado falta, mesmo de geração pronta, e nenhuma consulta sai', async () => {
    const { check, find, generation } = setup();
    const ready = generation();

    expect(idsOf(await check.check(ctx(documentWith(aiFill(ready.id), [ready.id]), null)))).toEqual(
      [ready.id],
    );
    expect(find).not.toHaveBeenCalled();
  });

  it('cor, degradê e lista vazia: nada falta e nenhuma consulta sai', async () => {
    const { check, find } = setup();

    expect(await check.check(ctx(documentWith({ kind: 'solid', color: '#FFFFFF' }, [])))).toEqual(
      [],
    );
    expect(
      await check.check(
        ctx(documentWith({ kind: 'gradient', from: '#FFFFFF', to: '#000000', angleDeg: 180 }, [])),
      ),
    ).toEqual([]);
    expect(find).not.toHaveBeenCalled();
  });
});
