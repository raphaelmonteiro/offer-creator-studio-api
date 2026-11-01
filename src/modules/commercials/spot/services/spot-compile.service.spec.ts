import { TerminalProviderError } from '../../../../shared/providers/provider-errors';
import { McSpot } from '../entities/mc-spot.entity';
import { McSpotVersion } from '../entities/mc-spot-version.entity';
import { SpotCompileService } from './spot-compile.service';
import { SpotSpokenCheckService } from './spot-spoken-check.service';
import { isolateEnv } from '../../../../common/testing/isolate-env';

jest.mock('./spot-audio-tools', () => ({
  spliceBeatAudio: jest.fn(async (_f: unknown, beats: Array<{ durationMs: number }>) => ({
    buffer: Buffer.from('mp3'),
    durationMs: beats.reduce((s, b) => s + b.durationMs, 0) + (beats.length - 1) * 200,
  })),
}));

const offer = (id: string, price: string) => ({
  id,
  kind: 'offer',
  productId: `p-${id}`,
  snapshot: { name: `Produto ${id}`, price, originalPrice: null, unit: null, imageUrl: null },
  spoken: 'x',
});

function documentWith(beats: unknown[]) {
  return {
    schemaVersion: 1,
    art: {
      kind: 'upload',
      assetId: 'a',
      sourceArt: null,
      widthPx: 1080,
      heightPx: 1350,
      aspectRatio: '4:5',
      hash: 'h',
    },
    character: {
      kitId: 'k',
      bibleVersion: 1,
      bibleVersionId: 'b',
      masterViewAssetId: 'm',
      voiceId: 'voz',
      voiceDelivery: null,
      lexicon: [{ term: 'Piccin', say: 'Pitchín' }],
      subject: 's',
      origin: 'mascot',
    },
    tier: 'economico',
    mode: 'over_art',
    contextSource: 'art_as_is',
    region: { x: 0, y: 0.66, w: 0.45, h: 0.34 },
    coverage: { status: 'confirmed', source: 'operator', regions: [] },
    beats,
    plan: { preset: 'apresenta', candidatesPerRound: 2 },
    coverageMoments: [],
    finish: {
      vignette: false,
      backgroundPreset: 'none',
      channel: null,
      music: false,
      captions: false,
    },
  };
}

function setup(
  doc: unknown,
  opts: { ttsError?: Error; durationMs?: number; status?: string } = {},
) {
  const version = {
    id: 'v1',
    spotId: 's1',
    version: 1,
    status: opts.status ?? 'compiling',
    document: doc,
    ownCredits: 0,
    accumulatedCredits: 0,
  };
  const spot = { id: 's1', userId: 'u1', title: 'Spot', currentVersionId: 'v1' };
  const repos = new Map<unknown, unknown>([
    [McSpotVersion, { findOneBy: jest.fn().mockResolvedValue(version) }],
    [McSpot, { findOneBy: jest.fn().mockResolvedValue(spot) }],
    [
      Object,
      { save: jest.fn(async (row: Record<string, unknown>) => ({ id: 'audio-1', ...row })) },
    ],
  ]);
  const alertWon = { affected: 1 };
  const manager = {
    createQueryBuilder: () => {
      const qb: Record<string, unknown> = {};
      for (const m of ['update', 'set', 'where']) qb[m] = () => qb;
      qb.execute = async () => alertWon;
      return qb;
    },
  };
  const dataSource = {
    getRepository: (e: unknown) => repos.get(e) ?? repos.get(Object),
    transaction: (fn: (m: unknown) => unknown) => fn(manager),
  };
  const tts = {
    synthesizeBeat: opts.ttsError
      ? jest.fn().mockRejectedValue(opts.ttsError)
      : jest.fn(async (r: { beatId: string }) => ({
          assetId: `tts-${r.beatId}`,
          fileUrl: `/u/${r.beatId}.mp3`,
          durationMs: opts.durationMs ?? 3000,
          alignment: null,
          cached: false,
          usd: 0.01,
        })),
  };
  const storage = {
    readUploadsFile: jest.fn().mockResolvedValue(Buffer.from('a')),
    spotRelDir: () => 'dir',
    saveFile: jest.fn().mockResolvedValue('/uploads/dir/audio.mp3'),
  };
  const moves: Array<Record<string, any>> = [];
  const state = {
    move: jest.fn(async (_m: unknown, mv: Record<string, any>) => {
      moves.push(mv);
      return true;
    }),
  };
  const commercials = { appendEvent: jest.fn() };
  const service = new SpotCompileService(
    dataSource as never,
    tts as never,
    {} as never,
    storage as never,
    state as never,
    commercials as never,
    { notify: jest.fn() } as never,
    new SpotSpokenCheckService({} as never, {} as never, {} as never),
    { proceed: jest.fn() } as never,
  );
  return { service, tts, moves, spot, commercials, alertWon };
}

const job = { spotId: 's1', versionId: 'v1' };

describe('SpotCompileService — compilação do roteiro', () => {
  isolateEnv({ clear: ['MC_SPOT_', 'MC_KIT_', 'MC_PIPELINE_'] });
  it('5 beats × 3 s: timeline = soma + 200 ms entre beats, léxico só no TTS, compiling → compiled', async () => {
    const beats = [
      { id: 'a', kind: 'opening', text: 'Olha as ofertas do Piccin!' },
      offer('o1', '5,89'),
      offer('o2', '1,99'),
      offer('o3', '2,99'),
      { id: 'f', kind: 'closing', text: 'Venha conhecer o mercado.' },
    ];
    const { service, tts, moves } = setup(documentWith(beats));
    await service.compile(job);
    expect(tts.synthesizeBeat.mock.calls[0][0].ttsText).toBe('Olha as ofertas do Pitchín!');
    expect(tts.synthesizeBeat.mock.calls[1][0].ttsText).toBe(
      'Produto o1, por cinco reais e oitenta e nove centavos',
    );
    const move = moves[0];
    expect(move).toMatchObject({ from: 'compiling', to: 'compiled' });
    const compiled = move.patch.compiled;
    expect(compiled.beats[4].startMs).toBe(4 * 3000 + 4 * 200);
    expect(compiled.totalMs).toBe(5 * 3000 + 4 * 200);
    expect(compiled.engine).toMatchObject({ key: 'hedra_c3' });
    expect(compiled.warnings).toEqual([]);
    // 5 × US$ 0,01 = 0,05 → 1 crédito de preparo
    expect(move.patch.ownCredits).toBe(1);
    expect(move.patch.compileHash).toBe(compiled.compileHash);
  });

  it('roteiro de 34 s: compila com aviso SPOT_DURATION_OUT_OF_RANGE (a cotação recusa), sem chamar motor', async () => {
    const beats = [offer('o1', '5,89'), offer('o2', '1,99')];
    const { service, moves } = setup(documentWith(beats), { durationMs: 17000 });
    await service.compile(job);
    expect(moves[0].to).toBe('compiled');
    const w = moves[0].patch.compiled.warnings[0];
    expect(w).toMatchObject({ code: 'SPOT_DURATION_OUT_OF_RANGE' });
    expect(w.details).toMatchObject({ hint: 'shorten_script' });
    expect(moves[0].patch.compiled.engine).toBeNull();
  });

  it('voz sem cota: needs_attention com o texto P-27 e sem vazar o fornecedor', async () => {
    const { service, moves, commercials } = setup(documentWith([offer('o1', '5,89')]), {
      ttsError: new TerminalProviderError('exhausted balance', 'quota'),
    });
    await service.compile(job);
    expect(commercials.appendEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ kind: 'admin_alert', refKind: 'spot' }),
    );
    expect(moves[0]).toMatchObject({ from: 'compiling', to: 'needs_attention' });
    expect(moves[0].patch.failure).toMatchObject({ code: 'quota', action: 'tentar_mais_tarde' });
    expect(moves[0].patch.failure.message).not.toMatch(/balance|eleven/i);
  });

  it('admin_alert é um por spot: segunda falha com o alerta já gravado não repete', async () => {
    const { service, commercials, alertWon } = setup(documentWith([offer('o1', '5,89')]), {
      ttsError: new TerminalProviderError('x', 'quota'),
    });
    alertWon.affected = 0;
    await service.compile(job);
    expect(commercials.appendEvent).not.toHaveBeenCalled();
  });

  it('preço digitado na abertura vence antes de qualquer TTS (nenhuma chamada paga)', async () => {
    const beats = [
      { id: 'a', kind: 'opening', text: 'Tudo por R$ 9,99 hoje' },
      offer('o1', '5,89'),
    ];
    const { service, tts, moves } = setup(documentWith(beats));
    await service.compile(job);
    expect(tts.synthesizeBeat).not.toHaveBeenCalled();
    expect(moves[0].patch.failure).toMatchObject({ code: 'SPOT_TEXT_HAS_PRICE' });
  });

  it('job duplicado ou atrasado (versão fora de compiling) é no-op', async () => {
    const { service, tts, moves } = setup(documentWith([offer('o1', '5,89')]), {
      status: 'compiled',
    });
    await service.compile(job);
    expect(tts.synthesizeBeat).not.toHaveBeenCalled();
    expect(moves).toEqual([]);
  });

  describe('conferência do falado por STT (1.11)', () => {
    const withScenario = async (scenario: string, run: () => Promise<void>) => {
      const prev = process.env.MC_SPOT_STT_MOCK;
      process.env.MC_SPOT_STT_MOCK = scenario;
      try {
        await run();
      } finally {
        if (prev === undefined) delete process.env.MC_SPOT_STT_MOCK;
        else process.env.MC_SPOT_STT_MOCK = prev;
      }
    };
    const beats = () => [
      { id: 'a', kind: 'opening', text: 'Olha as ofertas!' },
      offer('o1', '24,90'),
      offer('o2', '5,89'),
    ];

    it('fala conferida: spokenCheck ok por oferta, sem aviso', async () => {
      await withScenario('ok', async () => {
        const { service, moves } = setup(documentWith(beats()), { durationMs: 6000 });
        await service.compile(job);
        const compiled = moves[0].patch.compiled;
        expect(moves[0].to).toBe('compiled');
        expect(compiled.beats[0].spokenCheck).toBeNull();
        expect(compiled.beats[1].spokenCheck).toMatchObject({ priceOk: true, nameOk: true });
        expect(
          compiled.warnings.filter((w: { code: string }) => w.code.startsWith('SPOKEN')),
        ).toEqual([]);
      });
    });

    it('preço falado errado: aviso em pt-BR por oferta, versão segue em compiled (nunca bloqueia sozinha)', async () => {
      await withScenario('wrong_price', async () => {
        const { service, moves } = setup(documentWith(beats()), { durationMs: 6000 });
        await service.compile(job);
        expect(moves[0].to).toBe('compiled');
        const warnings = moves[0].patch.compiled.warnings.filter(
          (w: { code: string }) => w.code === 'SPOKEN_PRICE_MISMATCH',
        );
        expect(warnings).toHaveLength(2);
        expect(warnings[0].message).toContain('preço de Produto o1');
      });
    });

    it('nome falado errado: aviso de nome, com o preço certo', async () => {
      await withScenario('wrong_name', async () => {
        const { service, moves } = setup(documentWith(beats()), { durationMs: 6000 });
        await service.compile(job);
        const codes = moves[0].patch.compiled.warnings.map((w: { code: string }) => w.code);
        expect(codes).toContain('SPOKEN_NAME_MISMATCH');
        expect(codes).not.toContain('SPOKEN_PRICE_MISMATCH');
      });
    });

    it('STT fora do ar até o fim das tentativas: needs_attention com provider_transient, sem chamar o motor', async () => {
      await withScenario('down', async () => {
        const { service, moves } = setup(documentWith(beats()), { durationMs: 6000 });
        await service.compile(job);
        expect(moves[0]).toMatchObject({ from: 'compiling', to: 'needs_attention' });
        expect(moves[0].patch.failure).toMatchObject({
          code: 'provider_transient',
          action: 'refazer',
        });
        expect(moves[0].patch.failure.message).not.toMatch(/503|eleven|stt/i);
      });
    });
  });
});
