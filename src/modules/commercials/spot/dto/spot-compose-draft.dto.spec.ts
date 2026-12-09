import { composeBlock, composeDescriptorFixture } from '../domain/spot-compose-descriptor.testutil';
import {
  CreateSpotComposeDraftDto,
  ListSpotComposeDraftsQueryDto,
  SaveSpotComposeDraftDto,
  ValidateSpotComposeDto,
} from './spot-compose-draft.dto';
import { clone, pipeErrors, throughPipe } from './spot-compose-dto.testutil';

/** A primeira mensagem do 400 (vazio se o corpo passa): um campo ruim pode gerar mais de uma. */
const firstError = async (Dto: new () => object, body: unknown): Promise<string[]> =>
  (await pipeErrors(Dto, body)).slice(0, 1);

const KEY = '11111111-1111-4111-8111-111111111111';
const document = (): object => clone(composeDescriptorFixture());

describe('CreateSpotComposeDraftDto (forma, 400)', () => {
  const ok = { creationKey: KEY };

  it('só a creationKey basta, e o reenvio do mesmo corpo dá o mesmo resultado', async () => {
    expect(await firstError(CreateSpotComposeDraftDto, ok)).toEqual([]);
    const body = {
      ...ok,
      title: 'Ofertas da semana 49',
      tier: 'premium',
      preset: 'aponta',
      document: document(),
    };
    const first = await throughPipe(CreateSpotComposeDraftDto, body);
    const second = await throughPipe(CreateSpotComposeDraftDto, body);
    expect(first).toEqual(second);
    expect('value' in first && first.value).toMatchObject({ tier: 'premium', preset: 'aponta' });
  });

  it('creationKey faltando ou que não é uuid', async () => {
    expect(await firstError(CreateSpotComposeDraftDto, {})).toEqual([
      expect.stringContaining('creationKey'),
    ]);
    expect(await firstError(CreateSpotComposeDraftDto, { creationKey: 'abc' })).toEqual([
      expect.stringContaining('creationKey'),
    ]);
    expect(await firstError(CreateSpotComposeDraftDto, { creationKey: null })).toEqual([
      expect.stringContaining('creationKey'),
    ]);
  });

  it('título de 121 caracteres, em branco ou nulo', async () => {
    expect(await firstError(CreateSpotComposeDraftDto, { ...ok, title: 'a'.repeat(120) })).toEqual(
      [],
    );
    for (const title of ['a'.repeat(121), '', '   ', null]) {
      expect(await firstError(CreateSpotComposeDraftDto, { ...ok, title })).not.toEqual([]);
    }
  });

  it('tier "ouro", preset "acena" e nulo em tier, preset ou document são 400, nas duas vezes que o corpo chega', async () => {
    const bad = [
      { tier: 'ouro' },
      { preset: 'acena' },
      { tier: null },
      { preset: null },
      { document: null },
    ];
    for (const extra of bad) {
      for (let attempt = 0; attempt < 2; attempt++) {
        expect(await firstError(CreateSpotComposeDraftDto, { ...ok, ...extra })).toEqual([
          expect.stringContaining(Object.keys(extra)[0]),
        ]);
      }
    }
  });

  it('document inválido dentro do corpo de criar é 400 com o caminho', async () => {
    const broken = { ...(document() as { format: string }), format: '1:1' };
    expect(await firstError(CreateSpotComposeDraftDto, { ...ok, document: broken })).toEqual([
      expect.stringContaining('document.format'),
    ]);
  });
});

describe('SaveSpotComposeDraftDto (forma, 400)', () => {
  const ok = (): object => ({
    mutationId: KEY,
    expectedRevision: 3,
    title: 'Ofertas da semana 49',
    tier: 'economico',
    preset: 'comemora',
    document: document(),
  });

  it('o corpo completo passa', async () => {
    expect(await firstError(SaveSpotComposeDraftDto, ok())).toEqual([]);
  });

  it.each(['mutationId', 'expectedRevision', 'title', 'tier', 'preset', 'document'])(
    '%s ausente ou nulo é 400, na primeira gravação e no reenvio',
    async (field) => {
      const missing = { ...ok() } as Record<string, unknown>;
      delete missing[field];
      const nulled = { ...ok(), [field]: null };
      for (let attempt = 0; attempt < 2; attempt++) {
        expect(await firstError(SaveSpotComposeDraftDto, missing)).toEqual([
          expect.stringContaining(field),
        ]);
        expect((await firstError(SaveSpotComposeDraftDto, nulled))[0]).toContain(field);
      }
    },
  );

  it('preset "acena", tier fora da lista, revisão zero ou fracionária e mutationId que não é uuid', async () => {
    const cases: Array<[string, unknown]> = [
      ['preset', 'acena'],
      ['tier', 'ouro'],
      ['expectedRevision', 0],
      ['expectedRevision', 1.5],
      ['mutationId', 'x'],
    ];
    for (const [field, value] of cases) {
      expect(await firstError(SaveSpotComposeDraftDto, { ...ok(), [field]: value })).toEqual([
        expect.stringContaining(field),
      ]);
    }
  });
});

describe('ValidateSpotComposeDto e ListSpotComposeDraftsQueryDto (forma, 400)', () => {
  it('validate pede o document, sem nulo', async () => {
    expect(await firstError(ValidateSpotComposeDto, { document: document() })).toEqual([]);
    expect(await firstError(ValidateSpotComposeDto, { document: null })).toEqual([
      expect.stringContaining('document'),
    ]);
    expect(await firstError(ValidateSpotComposeDto, { document: document(), extra: 1 })).toEqual([
      expect.stringContaining('extra'),
    ]);
  });

  it('lista: limit 51 e page 0 são 400; limit 50 e a página 1 passam, e o texto numérico vira número', async () => {
    expect(await firstError(ListSpotComposeDraftsQueryDto, { limit: '51' })).toEqual([
      expect.stringContaining('limit'),
    ]);
    expect(await firstError(ListSpotComposeDraftsQueryDto, { page: '0' })).toEqual([
      expect.stringContaining('page'),
    ]);
    expect(await firstError(ListSpotComposeDraftsQueryDto, { page: 'x' })).toEqual([
      expect.stringContaining('page'),
    ]);
    const ok = await throughPipe(ListSpotComposeDraftsQueryDto, { page: '1', limit: '50' });
    expect('value' in ok && ok.value).toEqual({ page: 1, limit: 50 });
  });
});

describe('imageCopies do card nas portas do descritor (400)', () => {
  /** O descritor de teste com `imageCopies` no primeiro card da peça de ofertas. */
  const withCopies = (imageCopies: unknown): object => {
    const descriptor = clone(composeDescriptorFixture());
    Reflect.set(composeBlock(descriptor, 'offers').cards[0], 'imageCopies', imageCopies);
    return descriptor;
  };

  it.each([
    ['criar o rascunho', CreateSpotComposeDraftDto, { creationKey: KEY }],
    [
      'salvar o rascunho',
      SaveSpotComposeDraftDto,
      {
        mutationId: KEY,
        expectedRevision: 3,
        title: 'Ofertas da semana 49',
        tier: 'economico',
        preset: 'comemora',
      },
    ],
    ['validar a peça', ValidateSpotComposeDto, {}],
  ])('%s: count 3 passa e count 7 é 400 com o caminho do card', async (_door, Dto, base) => {
    expect(await firstError(Dto, { ...base, document: withCopies({ count: 3 }) })).toEqual([]);

    const refused = await pipeErrors(Dto, { ...base, document: withCopies({ count: 7 }) });
    expect(refused.length).toBeGreaterThan(0);
    expect(refused.every((m) => m.startsWith('document.blocks.2.cards.0.imageCopies.count'))).toBe(
      true,
    );
  });
  it.each([
    ['criar o rascunho', CreateSpotComposeDraftDto, { creationKey: KEY }],
    [
      'salvar o rascunho',
      SaveSpotComposeDraftDto,
      {
        mutationId: KEY,
        expectedRevision: 3,
        title: 'Ofertas da semana 49',
        tier: 'economico',
        preset: 'comemora',
      },
    ],
    ['validar a peça', ValidateSpotComposeDto, {}],
  ])(
    'Cópias soltas em todas as portas, %s: uma cópia solta passa e w 0,05 é 400 com o caminho de placed.0.w',
    async (_door, Dto, base) => {
      const placed = (w: number) => ({ count: 3, placed: [{ index: 1, x: 0.55, y: 0.6, w }] });

      expect(await firstError(Dto, { ...base, document: withCopies(placed(0.35)) })).toEqual([]);

      const refused = await pipeErrors(Dto, { ...base, document: withCopies(placed(0.05)) });
      expect(refused.length).toBeGreaterThan(0);
      expect(
        refused.every((m) => m.startsWith('document.blocks.2.cards.0.imageCopies.placed.0.w')),
      ).toBe(true);
    },
  );
});
