import { realCommercialsReading } from '../../render-gate.testutil';
import { renderHeartbeat } from '../../../../shared/ffmpeg/render-heartbeat.testutil';
import { computeCompileHash } from '../domain/spot-compiled';
import { composedSpotDocument } from '../domain/spot-composed-document.testutil';
import { McSpot } from '../entities/mc-spot.entity';
import { McSpotVersion } from '../entities/mc-spot-version.entity';
import { SpotPrepareService } from './spot-prepare.service';

const offerBeat = {
  id: 'o1',
  kind: 'offer',
  productId: 'p',
  snapshot: { name: 'Arroz', price: '5,89', originalPrice: null, unit: null, imageUrl: null },
  spoken: 'x',
};
const doc = (over: Record<string, unknown> = {}) => ({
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
    lexicon: [],
    subject: 's',
    origin: 'mascot',
  },
  tier: 'economico',
  mode: 'over_art',
  contextSource: 'art_as_is',
  region: { x: 0, y: 0.66, w: 0.45, h: 0.34 },
  coverage: { status: 'confirmed', source: 'operator', regions: [] },
  beats: [offerBeat],
  plan: { preset: 'apresenta', candidatesPerRound: 2 },
  coverageMoments: [],
  finish: {
    vignette: false,
    backgroundPreset: 'none',
    channel: null,
    music: false,
    captions: false,
  },
  ...over,
});

function setup(version: Record<string, unknown>, runs = 1, commercials?: unknown) {
  const spot = { id: 's1', userId: 'u1', currentVersionId: 'v1', revision: 3 };
  const fullVersion = { id: 'v1', spotId: 's1', version: 1, compileHash: null, ...version };
  const repos = new Map<unknown, unknown>([
    [McSpot, { findOneBy: jest.fn().mockResolvedValue(spot) }],
    [McSpotVersion, { findOneBy: jest.fn().mockResolvedValue(fullVersion) }],
  ]);
  const manager = { findOneByOrFail: jest.fn().mockResolvedValue({ revision: 4 }) };
  const dataSource = {
    getRepository: (e: unknown) => repos.get(e),
    transaction: (fn: (m: unknown) => unknown) => fn(manager),
  };
  const state = { move: jest.fn().mockResolvedValue(true) };
  const queue = { publish: jest.fn().mockResolvedValue('job') };
  const views = { load: jest.fn().mockResolvedValue({ id: 's1' }) };
  const executions = { countSpeechRuns: jest.fn().mockResolvedValue(runs) };
  const service = new SpotPrepareService(
    dataSource as never,
    state as never,
    queue as never,
    views as never,
    executions as never,
    (commercials ?? { assertRenderAvailable: jest.fn().mockResolvedValue(undefined) }) as never,
  );
  return { service, state, queue, executions };
}

beforeAll(() => {
  process.env.MC_FORMATS = 'spot';
});
afterAll(() => {
  delete process.env.MC_FORMATS;
});

describe('SpotPrepareService', () => {
  it('worker sem o Remotion: 422 RENDER_UNAVAILABLE, o rascunho fica e nenhum trabalho pago é enfileirado', async () => {
    const commercials = realCommercialsReading(
      renderHeartbeat({ remotion: '@remotion/bundler: não encontrado' }),
    );
    const { service, state, queue } = setup({ status: 'draft', document: doc() }, 1, commercials);
    const refused = await service.prepare('u1', 's1', 3).then(
      () => null,
      (err: { getStatus(): number; getResponse(): Record<string, unknown> }) => ({
        status: err.getStatus(),
        body: err.getResponse(),
      }),
    );
    expect(refused).toMatchObject({
      status: 422,
      body: { code: 'RENDER_UNAVAILABLE', details: { missing: ['remotion'] } },
    });
    expect(state.move).not.toHaveBeenCalled(); // o spot segue em rascunho
    expect(queue.publish).not.toHaveBeenCalled(); // a compilação é quem paga a fala, a conferência e a leitura da imagem
  });

  it('worker sem o compositor: a mesma recusa, com missing compositor', async () => {
    const commercials = realCommercialsReading(
      renderHeartbeat({ compositor: 'sem resposta em 20 s' }),
    );
    const { service, queue } = setup({ status: 'draft', document: doc() }, 1, commercials);
    await expect(service.prepare('u1', 's1', 3)).rejects.toMatchObject({
      response: { code: 'RENDER_UNAVAILABLE', details: { missing: ['compositor'] } },
    });
    expect(queue.publish).not.toHaveBeenCalled();
  });

  it('draft válido: CAS draft → compiling com a revisão do cliente e job na mesma transação', async () => {
    const { service, state, queue } = setup({ status: 'draft', document: doc() });
    const result = await service.prepare('u1', 's1', 3);
    expect(result.replayed).toBe(false);
    expect(state.move).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ from: 'draft', to: 'compiling', expectedRevision: 3 }),
    );
    expect(queue.publish).toHaveBeenCalledWith(
      'mc.spot',
      expect.objectContaining({ kind: 'compile', versionId: 'v1' }),
      expect.objectContaining({ manager: expect.anything() }),
    );
  });

  it('repetição: já compiling devolve o estado atual sem enfileirar', async () => {
    const { service, queue } = setup({ status: 'compiling', document: doc() });
    expect((await service.prepare('u1', 's1', 1)).replayed).toBe(true);
    expect(queue.publish).not.toHaveBeenCalled();
  });

  it('repetição: compiled com o mesmo hash não faz nova chamada paga', async () => {
    const document = doc();
    const { service, queue } = setup({
      status: 'compiled',
      document,
      compileHash: computeCompileHash(document as never),
    });
    expect((await service.prepare('u1', 's1', 1)).replayed).toBe(true);
    expect(queue.publish).not.toHaveBeenCalled();
  });

  it('repetição depois da detecção da caixa do personagem: 200 idempotente (R78)', async () => {
    const document = doc();
    const compileHash = computeCompileHash(document as never);
    const detected = {
      ...document,
      coverage: { ...document.coverage, characterBox: { x: 0, y: 0, w: 0.3, h: 0.3 } },
    };
    const { service, queue } = setup({ status: 'compiled', document: detected, compileHash });
    expect((await service.prepare('u1', 's1', 1)).replayed).toBe(true);
    expect(queue.publish).not.toHaveBeenCalled();
  });

  it('arte enviada sem cobertura confirmada: 422 SPOT_COVERAGE_REQUIRED, nada enfileirado', async () => {
    const { service, queue } = setup({
      status: 'draft',
      document: doc({ coverage: { status: 'pending', source: 'operator', regions: [] } }),
    });
    await expect(service.prepare('u1', 's1', 3)).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'SPOT_COVERAGE_REQUIRED' }),
    });
    expect(queue.publish).not.toHaveBeenCalled();
  });

  it('estado que não é draft: 409 SPOT_INVALID_STATE', async () => {
    const { service } = setup({ status: 'generating', document: doc() });
    await expect(service.prepare('u1', 's1', 3)).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'SPOT_INVALID_STATE' }),
    });
  });

  it('regenerar a fala: compiled → draft → compiling, com o beat no job', async () => {
    const { service, state, queue } = setup({ status: 'compiled', document: doc() }, 1);
    await service.regenerateSpeech('u1', 's1', 'o1', 3);
    expect(state.move).toHaveBeenNthCalledWith(
      1,
      expect.anything(),
      expect.objectContaining({ from: 'compiled', to: 'draft', expectedRevision: 3 }),
    );
    expect(state.move).toHaveBeenNthCalledWith(
      2,
      expect.anything(),
      expect.objectContaining({ from: 'draft', to: 'compiling' }),
    );
    expect(queue.publish.mock.calls[0][1]).toMatchObject({ regenerateBeatId: 'o1' });
  });

  it('4ª geração do mesmo texto: 422 SPOT_SPEECH_RETRY_LIMIT; beat inexistente: 404', async () => {
    const { service } = setup({ status: 'compiled', document: doc() }, 4);
    await expect(service.regenerateSpeech('u1', 's1', 'o1', 3)).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'SPOT_SPEECH_RETRY_LIMIT' }),
    });
    await expect(service.regenerateSpeech('u1', 's1', 'nada', 3)).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'SPOT_BEAT_NOT_FOUND' }),
    });
  });
});

describe('SpotPrepareService: guarda do personagem no spot composto (C-6)', () => {
  /** O spot composto com a janela do personagem em cima de um card: a guarda da janela recusaria, a da silhueta decide. */
  const composedOverCard = () => {
    const document = composedSpotDocument();
    document.region = { x: 0.06, y: 0.12, w: 0.3, h: 0.1 };
    return document;
  };
  it('a janela sobre um card: prepare passa e enfileira o roteiro', async () => {
    const document = composedOverCard();
    const { service, queue } = setup({ status: 'draft', document });

    const result = await service.prepare('u1', 's1', 3);

    expect(result.replayed).toBe(false);
    expect(queue.publish).toHaveBeenCalledTimes(1);
  });

  it('arte enviada com a janela sobre a cobertura: segue 422 SPOT_REGION_INVALID pela guarda da janela', async () => {
    const covered = doc({
      region: { x: 0.4, y: 0.4, w: 0.3, h: 0.3 },
      coverage: {
        status: 'confirmed',
        source: 'operator',
        regions: [
          {
            id: 'r1',
            kind: 'price',
            box: { x: 0.5, y: 0.5, w: 0.2, h: 0.1 },
            offerBeatId: 'o1',
            layer: { source: 'art_pixels' },
          },
        ],
      },
    });
    const { service, queue } = setup({ status: 'draft', document: covered });

    await expect(service.prepare('u1', 's1', 3)).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'SPOT_REGION_INVALID' }),
    });

    expect(queue.publish).not.toHaveBeenCalled();
  });
});
