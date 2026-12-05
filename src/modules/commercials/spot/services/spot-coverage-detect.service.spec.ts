import * as sharp from 'sharp';
import { AnimationAsset } from '../../../../shared/media-assets/animation-asset.entity';
import { McSpot } from '../entities/mc-spot.entity';
import { McSpotVersion } from '../entities/mc-spot-version.entity';
import {
  parseCharacterBox,
  parseCoverageDetect,
  SPOT_COVERAGE_DETECT_PROMPT,
} from '../domain/spot-coverage-detect';
import { SpotCoverageDetectService } from './spot-coverage-detect.service';

type ArtKind = 'upload' | 'chroma' | 'generated' | 'composed';
const document = (kind: ArtKind) => ({
  schemaVersion: 1,
  art: { kind, assetId: 'a', widthPx: 100, heightPx: 100 },
});

async function setup(opts: { status?: string; artKind?: ArtKind; owned?: boolean } = {}) {
  const png = await sharp({
    create: { width: 40, height: 40, channels: 3, background: '#fff' },
  })
    .png()
    .toBuffer();
  const repos = new Map<unknown, { findOneBy: jest.Mock }>([
    [
      McSpot,
      {
        findOneBy: jest.fn(async () =>
          opts.owned === false ? null : { id: 's', userId: 'u', currentVersionId: 'v' },
        ),
      },
    ],
    [
      McSpotVersion,
      {
        findOneBy: jest.fn(async () => ({
          id: 'v',
          status: opts.status ?? 'draft',
          document: document(opts.artKind ?? 'upload'),
        })),
      },
    ],
    [AnimationAsset, { findOneBy: jest.fn(async () => ({ fileUrl: '/uploads/a.png' })) }],
  ]);
  const query = jest.fn(async () => []);
  const dataSource = { getRepository: (e: unknown) => repos.get(e), query };
  const storage = { readUploadsFile: jest.fn(async () => png) };
  const gemini = { describeImages: jest.fn() };
  const ledger = {
    recordPaidCall: jest.fn(async () => 'call'),
    settlePaidCall: jest.fn(async () => true),
  };
  const service = new SpotCoverageDetectService(
    dataSource as never,
    storage as never,
    gemini as never,
    ledger as never,
  );
  return { service, gemini, ledger, query };
}

describe('SpotCoverageDetectService', () => {
  const kit = process.env.MC_KIT_PROVIDER;
  beforeEach(() => {
    process.env.MC_KIT_PROVIDER = 'mock';
    delete process.env.MC_SPOT_COVERAGE_MOCK;
  });
  afterAll(() => {
    if (kit === undefined) delete process.env.MC_KIT_PROVIDER;
    else process.env.MC_KIT_PROVIDER = kit;
  });

  it('mock: devolve sugestões fixas sem visão paga nem ledger', async () => {
    const { service, gemini, ledger } = await setup();
    const out = await service.detect('u', 's');
    expect(out.model).toBe('mock');
    expect(out.regions.length).toBeGreaterThan(0);
    expect(out.regions[0]).toMatchObject({ origin: 'detected' });
    expect(gemini.describeImages).not.toHaveBeenCalled();
    expect(ledger.recordPaidCall).not.toHaveBeenCalled();
  });

  it('mock error: devolve regions [] com error (200), sem exceção', async () => {
    process.env.MC_SPOT_COVERAGE_MOCK = 'error';
    try {
      const { service } = await setup();
      await expect(service.detect('u', 's')).resolves.toMatchObject({
        regions: [],
        error: expect.any(String),
      });
    } finally {
      delete process.env.MC_SPOT_COVERAGE_MOCK;
    }
  });

  it('spot de outro usuário é 404; fora de draft/compiled é 409 SPOT_INVALID_STATE', async () => {
    await expect((await setup({ owned: false })).service.detect('x', 's')).rejects.toMatchObject({
      status: 404,
    });
    await expect(
      (await setup({ status: 'generating' })).service.detect('u', 's'),
    ).rejects.toMatchObject({ response: { code: 'SPOT_INVALID_STATE' } });
  });

  it('arte do chroma: cobertura vem do layout, sem chamada de visão', async () => {
    process.env.MC_KIT_PROVIDER = 'gemini';
    const { service, gemini } = await setup({ artKind: 'chroma' });
    const out = await service.detect('u', 's');
    expect(out.regions).toEqual([]);
    expect(out.error).toBeDefined();
    expect(gemini.describeImages).not.toHaveBeenCalled();
  });

  it('peça composta: 422 SPOT_COMPOSED_OPERATION_UNAVAILABLE com "as regiões vêm da peça", sem visão e sem linha no ledger', async () => {
    process.env.MC_KIT_PROVIDER = 'gemini';
    const { service, gemini, ledger } = await setup({ artKind: 'composed' });
    await expect(service.detect('u', 's')).rejects.toMatchObject({
      status: 422,
      response: {
        code: 'SPOT_COMPOSED_OPERATION_UNAVAILABLE',
        message: 'Na peça composta, as regiões vêm da peça e não mudam aqui.',
      },
    });
    expect(gemini.describeImages).not.toHaveBeenCalled();
    expect(ledger.recordPaidCall).not.toHaveBeenCalled();
  });

  it('peça composta em estado que já não edita: segue 422 da peça, e não o 409 do estado', async () => {
    const { service } = await setup({ artKind: 'composed', status: 'generating' });
    await expect(service.detect('u', 's')).rejects.toMatchObject({
      status: 422,
      response: { code: 'SPOT_COMPOSED_OPERATION_UNAVAILABLE' },
    });
  });

  it('peça montada: ART_GENERATED, sem visão e sem linha no ledger', async () => {
    process.env.MC_KIT_PROVIDER = 'gemini';
    const { service, gemini, ledger } = await setup({ artKind: 'generated' });
    await expect(service.detect('u', 's')).resolves.toEqual({
      regions: [],
      model: '',
      error: 'ART_GENERATED',
    });
    expect(gemini.describeImages).not.toHaveBeenCalled();
    expect(ledger.recordPaidCall).not.toHaveBeenCalled();
  });

  it('real: interpreta a resposta e fecha a linha de visão com custo', async () => {
    process.env.MC_KIT_PROVIDER = 'gemini';
    const { service, gemini, ledger } = await setup();
    gemini.describeImages.mockResolvedValue(
      '{"regions":[{"kind":"price","x":0.1,"y":0.2,"w":0.3,"h":0.1,"confidence":0.9}]}',
    );
    const out = await service.detect('u', 's');
    expect(out.regions).toEqual([
      {
        id: 'det-1',
        kind: 'price',
        box: { x: 0.1, y: 0.2, w: 0.3, h: 0.1 },
        origin: 'detected',
        confidence: 0.9,
      },
    ]);
    expect(out.error).toBeUndefined();
    expect(ledger.settlePaidCall).toHaveBeenCalledWith(
      'call',
      expect.objectContaining({ result: 'ok' }),
    );
  });

  it('falha ou resposta ruim da visão: 200 com regions [] e error, nunca exceção', async () => {
    process.env.MC_KIT_PROVIDER = 'gemini';
    const { service, gemini, ledger } = await setup();
    gemini.describeImages.mockRejectedValueOnce(new Error('quota'));
    const down = await service.detect('u', 's');
    expect(down).toMatchObject({
      regions: [],
      error: expect.stringMatching(/Marque as regiões à mão/),
    });
    expect(down.error).not.toMatch(/quota|HTTP/i);
    expect(ledger.settlePaidCall).toHaveBeenCalledWith(
      'call',
      expect.objectContaining({ result: expect.not.stringMatching(/^ok$/) }),
    );
    gemini.describeImages.mockResolvedValueOnce('nada de json');
    expect(await service.detect('u', 's')).toMatchObject({
      regions: [],
      error: expect.any(String),
    });
  });
});

describe('caixa do personagem (B8, D53)', () => {
  const kit = process.env.MC_KIT_PROVIDER;
  beforeEach(() => {
    process.env.MC_KIT_PROVIDER = 'gemini';
  });
  afterAll(() => {
    if (kit === undefined) delete process.env.MC_KIT_PROVIDER;
    else process.env.MC_KIT_PROVIDER = kit;
  });

  it('a mesma chamada de visão pede o personagem; a caixa volta e é gravada ao lado da cobertura', async () => {
    const { service, gemini, query } = await setup();
    gemini.describeImages.mockResolvedValue(
      '{"regions":[],"character":{"x":0.02,"y":0.03,"w":0.5,"h":0.4}}',
    );
    const out = await service.detect('u', 's');
    expect(gemini.describeImages).toHaveBeenCalledTimes(1);
    expect(gemini.describeImages.mock.calls[0][0].prompt).toBe(SPOT_COVERAGE_DETECT_PROMPT);
    expect(SPOT_COVERAGE_DETECT_PROMPT).toMatch(/CHARACTER/);
    expect(out.characterBox).toEqual({ x: 0.02, y: 0.03, w: 0.5, h: 0.4 });
    expect(query).toHaveBeenCalledWith(expect.stringContaining("'{coverage,characterBox}'"), [
      'v',
      '{"x":0.02,"y":0.03,"w":0.5,"h":0.4}',
    ]);
  });

  it('sem personagem visível: characterBox null é gravado; resposta sem o campo não grava', async () => {
    const { service, gemini, query } = await setup();
    gemini.describeImages.mockResolvedValueOnce('{"regions":[],"character":null}');
    expect((await service.detect('u', 's')).characterBox).toBeNull();
    expect(query).toHaveBeenCalledWith(expect.any(String), ['v', 'null']);
    query.mockClear();
    gemini.describeImages.mockResolvedValueOnce('{"regions":[]}');
    const out = await service.detect('u', 's');
    expect(out).not.toHaveProperty('characterBox');
    expect(query).not.toHaveBeenCalled();
  });

  it('falha ao gravar não derruba a sugestão', async () => {
    const { service, gemini, query } = await setup();
    query.mockRejectedValueOnce(new Error('db'));
    gemini.describeImages.mockResolvedValue('{"regions":[],"character":null}');
    await expect(service.detect('u', 's')).resolves.toMatchObject({ characterBox: null });
  });

  it('parseCharacterBox: limita ao quadro, null para inválida, undefined sem o campo', () => {
    expect(parseCharacterBox('{"character":{"x":0.8,"y":0,"w":0.5,"h":0.3}}')).toEqual({
      x: 0.8,
      y: 0,
      w: expect.closeTo(0.2),
      h: 0.3,
    });
    expect(parseCharacterBox('{"character":{"x":"a","y":0,"w":1,"h":1}}')).toBeNull();
    expect(parseCharacterBox('{"character":null}')).toBeNull();
    expect(parseCharacterBox('{"regions":[]}')).toBeUndefined();
    expect(parseCharacterBox('lixo')).toBeUndefined();
  });
});

describe('parseCoverageDetect', () => {
  it('limita as caixas ao quadro, descarta inválidas e troca tipo desconhecido por text', () => {
    const out = parseCoverageDetect(
      '{"regions":[{"kind":"zzz","x":0.8,"y":-1,"w":0.5,"h":0.2},{"kind":"logo","x":"a","y":0,"w":1,"h":1},{"kind":"photo","x":0,"y":0,"w":0,"h":1}]}',
    );
    expect(out).toEqual([
      expect.objectContaining({
        kind: 'text',
        box: { x: 0.8, y: 0, w: expect.closeTo(0.2), h: 0.2 },
      }),
    ]);
    expect(parseCoverageDetect('[]')).toBeNull();
  });
});
