import { SpotReviewService } from './spot-review.service';

process.env.MC_FORMATS = 'spot';

type Row = Record<string, any>;

function setup(opts: { status?: string; candidates?: Row[]; version?: Row } = {}) {
  const spot = { id: 's1', userId: 'u1', revision: 7, currentVersionId: 'v1' };
  const version: Row = {
    id: 'v1',
    spotId: 's1',
    version: 1,
    status: opts.status ?? 'in_review',
    chosenCandidateId: null,
    deliveredAssetId: null,
    deliveries: [],
    ...opts.version,
  };
  const candidates: Row[] = opts.candidates ?? [
    {
      id: 'c0',
      versionId: 'v1',
      status: 'ready',
      vetoes: [],
      framing: { ok: true },
      chosen: false,
    },
    {
      id: 'c1',
      versionId: 'v1',
      status: 'ready',
      vetoes: [],
      framing: { ok: true },
      chosen: false,
    },
  ];
  const updates: Array<[string, unknown, unknown]> = [];
  const manager = {
    findOneOrFail: async () => version,
    findBy: async () => candidates,
    update: jest.fn(async (entity: { name: string }, where: unknown, patch: unknown) => {
      updates.push([entity.name, where, patch]);
      if (entity.name === 'McSpotCandidate' && (where as Row).id && (patch as Row).vetoes) {
        candidates.find((c) => c.id === (where as Row).id)!.vetoes = (patch as Row).vetoes;
      }
    }),
  };
  const repos = new Map<string, unknown>([
    ['McSpot', { findOneBy: async () => spot }],
    [
      'McSpotVersion',
      {
        findOneBy: async ({ version: n }: Row) => (n === 1 ? version : null),
        findOneByOrFail: async () => version,
      },
    ],
    [
      'McSpotCandidate',
      { findOneBy: async ({ id }: Row) => candidates.find((c) => c.id === id) ?? null },
    ],
  ]);
  const dataSource = {
    getRepository: (e: { name: string }) => repos.get(e.name),
    transaction: (fn: (m: unknown) => unknown) => fn(manager),
  };
  const moves: Row[] = [];
  const state = {
    move: jest.fn(async (_m: unknown, mv: Row) => {
      moves.push(mv);
      return true;
    }),
  };
  const queue = { publish: jest.fn() };
  const views = {
    versionView: jest.fn(async () => ({ version: 1 })),
    load: jest.fn(async () => ({ id: 's1' })),
  };
  const service = new SpotReviewService(
    dataSource as never,
    state as never,
    queue as never,
    views as never,
  );
  return { service, version, candidates, moves, queue, updates, state };
}

const fail = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e) => ({ status: e.status, code: e.response?.code }),
  );

describe('SpotReviewService.setVetoes', () => {
  it('veta uma tomada: grava, recontabiliza vetoCount e a versão continua em in_review', async () => {
    const { service, updates, moves } = setup();
    await service.setVetoes(
      'u1',
      { spotId: 's1', version: 1, candidateId: 'c0' },
      { vetoes: ['invented_text'] },
    );
    expect(updates).toContainEqual([
      'McSpotCandidate',
      { id: 'c0' },
      { vetoes: ['invented_text'] },
    ]);
    expect(updates).toContainEqual(['McSpotVersion', { id: 'v1' }, { vetoCount: 1 }]);
    expect(moves).toHaveLength(0);
  });

  it('as duas vetadas: a versão vai a rejected (libera "gerar outro")', async () => {
    const { service, moves, candidates } = setup();
    candidates[1].vetoes = ['wrong_spoken_price'];
    await service.setVetoes(
      'u1',
      { spotId: 's1', version: 1, candidateId: 'c0' },
      { vetoes: ['invented_face'] },
    );
    expect(moves).toEqual([expect.objectContaining({ from: 'in_review', to: 'rejected' })]);
  });

  it('limpar um veto em rejected devolve in_review; repetir o mesmo PUT não move nada', async () => {
    const { service, moves, candidates } = setup({ status: 'rejected' });
    candidates[0].vetoes = ['invented_text'];
    candidates[1].vetoes = ['invented_text'];
    await service.setVetoes('u1', { spotId: 's1', version: 1, candidateId: 'c0' }, { vetoes: [] });
    expect(moves).toEqual([expect.objectContaining({ from: 'rejected', to: 'in_review' })]);
    moves.length = 0;
    const again = setup();
    await again.service.setVetoes(
      'u1',
      { spotId: 's1', version: 1, candidateId: 'c0' },
      { vetoes: [] },
    );
    await again.service.setVetoes(
      'u1',
      { spotId: 's1', version: 1, candidateId: 'c0' },
      { vetoes: [] },
    );
    expect(again.moves).toHaveLength(0);
  });

  it('tomada já escolhida (409), versão fora do gate (409), tomada de outra versão e versão inexistente (404)', async () => {
    const chosen = setup();
    chosen.candidates[0].chosen = true;
    expect(
      await fail(
        chosen.service.setVetoes(
          'u1',
          { spotId: 's1', version: 1, candidateId: 'c0' },
          { vetoes: [] },
        ),
      ),
    ).toEqual({
      status: 409,
      code: 'SPOT_CANDIDATE_CHOSEN',
    });
    // O5: escolhida com a versão já em montagem/entregue devolve SPOT_CANDIDATE_CHOSEN (não o estado genérico)
    for (const status of ['assembling', 'finalized']) {
      const late = setup({ status });
      late.candidates[0].chosen = true;
      expect(
        await fail(
          late.service.setVetoes(
            'u1',
            { spotId: 's1', version: 1, candidateId: 'c0' },
            { vetoes: ['invented_text'] },
          ),
        ),
      ).toEqual({ status: 409, code: 'SPOT_CANDIDATE_CHOSEN' });
    }
    const wrongState = setup({ status: 'finalized' });
    expect(
      await fail(
        wrongState.service.setVetoes(
          'u1',
          { spotId: 's1', version: 1, candidateId: 'c0' },
          { vetoes: [] },
        ),
      ),
    ).toEqual({
      status: 409,
      code: 'SPOT_INVALID_STATE',
    });
    const { service } = setup();
    expect(
      await fail(
        service.setVetoes('u1', { spotId: 's1', version: 1, candidateId: 'outra' }, { vetoes: [] }),
      ),
    ).toEqual({
      status: 404,
      code: 'SPOT_CANDIDATE_NOT_FOUND',
    });
    expect(
      await fail(
        service.setVetoes('u1', { spotId: 's1', version: 9, candidateId: 'c0' }, { vetoes: [] }),
      ),
    ).toEqual({
      status: 404,
      code: 'SPOT_VERSION_NOT_FOUND',
    });
  });
});

describe('SpotReviewService.choose', () => {
  const dto = (candidateId = 'c0') => ({ candidateId, expectedRevision: 7 });

  it('escolhe: in_review → approved → assembling, persiste a escolha e enfileira a montagem', async () => {
    const { service, moves, queue, updates } = setup();
    const result = await service.choose('u1', 's1', 1, dto());
    expect(result.replayed).toBe(false);
    expect(moves.map((m) => [m.from, m.to])).toEqual([
      ['in_review', 'approved'],
      ['approved', 'assembling'],
    ]);
    expect(moves[0]).toMatchObject({ expectedRevision: 7, patch: { chosenCandidateId: 'c0' } });
    expect(updates).toContainEqual(['McSpotCandidate', { id: 'c0' }, { chosen: true }]);
    expect(queue.publish).toHaveBeenCalledWith(
      'mc.render',
      { type: 'spot_assemble', spotId: 's1', versionId: 'v1' },
      expect.objectContaining({ singletonKey: 'spot-assemble:v1:c0:7' }),
    );
  });

  it('repetir a mesma escolha devolve o estado atual (200), sem remontar nem enfileirar', async () => {
    const { service, queue, moves } = setup({
      status: 'assembling',
      version: { chosenCandidateId: 'c0' },
    });
    const result = await service.choose('u1', 's1', 1, dto());
    expect(result.replayed).toBe(true);
    expect(moves).toHaveLength(0);
    expect(queue.publish).not.toHaveBeenCalled();
  });

  it('versão finalizada: trocar por OUTRA tomada guarda a entrega anterior em deliveries (0 crédito)', async () => {
    const { service, moves } = setup({
      status: 'finalized',
      version: { chosenCandidateId: 'c0', deliveredAssetId: 'final-1' },
    });
    await service.choose('u1', 's1', 1, dto('c1'));
    expect(moves[0]).toMatchObject({ from: 'finalized', to: 'approved' });
    expect(moves[0].patch.deliveries).toEqual([expect.objectContaining({ assetId: 'final-1' })]);
  });

  it('recusas: vetada, não pronta e enquadramento reprovado (422); nada é movido', async () => {
    for (const [row, code] of [
      [{ vetoes: ['invented_text'] }, 'SPOT_CANDIDATE_VETOED'],
      [{ status: 'generating' }, 'SPOT_CANDIDATE_NOT_READY'],
      [{ framing: { ok: false, reason: 'CROPPED_EDGE' } }, 'SPOT_CLIP_CROPPED'],
    ] as Array<[Row, string]>) {
      const { service, moves, candidates } = setup();
      Object.assign(candidates[0], row);
      expect(await fail(service.choose('u1', 's1', 1, dto()))).toEqual({ status: 422, code });
      expect(moves).toHaveLength(0);
    }
  });

  it('tomada de outro spot (404) e versão em estado errado (409)', async () => {
    const { service } = setup();
    expect(await fail(service.choose('u1', 's1', 1, dto('outra')))).toEqual({
      status: 404,
      code: 'SPOT_CANDIDATE_NOT_FOUND',
    });
    const rejected = setup({ status: 'rejected' });
    expect(await fail(rejected.service.choose('u1', 's1', 1, dto()))).toEqual({
      status: 409,
      code: 'SPOT_INVALID_STATE',
    });
  });

  it('revisão velha: o state.move lança 409 REVISION_CONFLICT e nada é enfileirado', async () => {
    const { service, state, queue } = setup();
    state.move.mockRejectedValueOnce(
      Object.assign(new Error('x'), { status: 409, response: { code: 'REVISION_CONFLICT' } }),
    );
    expect(await fail(service.choose('u1', 's1', 1, dto()))).toEqual({
      status: 409,
      code: 'REVISION_CONFLICT',
    });
    expect(queue.publish).not.toHaveBeenCalled();
  });
});
