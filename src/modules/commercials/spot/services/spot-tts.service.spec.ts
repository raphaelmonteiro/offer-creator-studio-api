import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { TerminalProviderError } from '../../../../shared/providers/provider-errors';
import { MC_VOICE_DELIVERY_DEFAULT } from '../../domain/mc-voice-delivery';
import { BeatTtsRequest, beatTtsHash, SpotTtsService } from './spot-tts.service';

const delivery = MC_VOICE_DELIVERY_DEFAULT;
const req: BeatTtsRequest = {
  userId: 'u1',
  spotId: 's1',
  versionId: 'v1',
  versionNumber: 1,
  beatId: 'b1',
  ttsText: 'Arroz, por vinte e quatro reais',
  voiceId: 'voz-real',
  delivery,
};
const alignment = {
  characters: ['a'],
  character_start_times_seconds: [0],
  character_end_times_seconds: [0.1],
};

function setup(opts: { cached?: unknown; error?: Error } = {}) {
  const saved: Array<Record<string, unknown>> = [];
  const repo = {
    findOne: jest.fn().mockResolvedValue(opts.cached ?? null),
    save: jest.fn(async (row: Record<string, unknown>) => {
      saved.push(row);
      return { id: 'asset-new', ...row };
    }),
  };
  const elevenLabs = {
    synthesizeWithTimestamps: opts.error
      ? jest.fn().mockRejectedValue(opts.error)
      : jest.fn().mockResolvedValue({ audio: Buffer.from('mp3'), alignment }),
  };
  const ffmpeg = {
    createTempDir: () => fs.mkdtemp(path.join(os.tmpdir(), 'spot-tts-spec-')),
    removeTempDir: (dir: string) => fs.rm(dir, { recursive: true, force: true }),
    probe: jest.fn().mockResolvedValue({ durationMs: 4321 }),
    run: jest.fn(async (args: string[]) => {
      await fs.writeFile(args[args.length - 1], Buffer.from('silence'));
    }),
  };
  const storage = {
    spotRelDir: () => 'commercials/u1/spots/s1/v1',
    saveFile: jest.fn().mockResolvedValue('/uploads/commercials/u1/spots/s1/v1/x.mp3'),
  };
  const ledger = {
    recordPaidCall: jest.fn().mockResolvedValue('call-1'),
    settlePaidCall: jest.fn().mockResolvedValue(true),
  };
  const executions = {
    begin: jest
      .fn()
      .mockResolvedValue({ execution: { id: 'ex-1', attempt: 1, status: 'running' }, done: false }),
    finish: jest.fn().mockResolvedValue(undefined),
  };
  const service = new SpotTtsService(
    { getRepository: () => repo } as never,
    elevenLabs as never,
    ffmpeg as never,
    storage as never,
    ledger as never,
    executions as never,
  );
  return { service, repo, elevenLabs, ledger, executions, saved, storage };
}

describe('SpotTtsService — TTS por beat com ledger e cache', () => {
  const previous = process.env.MC_PIPELINE_PROVIDER;
  afterEach(() => {
    if (previous === undefined) delete process.env.MC_PIPELINE_PROVIDER;
    else process.env.MC_PIPELINE_PROVIDER = previous;
  });

  it('real: abre o ledger com a estimativa por caractere, fecha ok, guarda o alinhamento e mede a duração', async () => {
    process.env.MC_PIPELINE_PROVIDER = 'real';
    const { service, ledger, saved, elevenLabs } = setup();
    const result = await service.synthesizeBeat(req);
    expect(elevenLabs.synthesizeWithTimestamps).toHaveBeenCalledTimes(1);
    expect(ledger.recordPaidCall).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'tts',
        provider: 'elevenlabs',
        estimatedUsd: (req.ttsText.length * 0.08) / 1000,
        links: { spotId: 's1', versionId: 'v1', executionId: 'ex-1' },
      }),
    );
    expect(ledger.settlePaidCall).toHaveBeenCalledWith(
      'call-1',
      expect.objectContaining({ result: 'ok', costSource: 'tariff' }),
    );
    expect(saved[0]).toMatchObject({
      kind: 'spot_tts',
      durationMs: 4321,
      contentHash: beatTtsHash(req),
      metadata: expect.objectContaining({ alignment, ttsText: req.ttsText }),
    });
    expect(result).toMatchObject({ cached: false, durationMs: 4321, usd: result.usd });
    expect(result.usd).toBeGreaterThan(0);
  });

  it('cache por hash: não chama o fornecedor e grava ledger ok com custo 0', async () => {
    process.env.MC_PIPELINE_PROVIDER = 'real';
    const cached = {
      id: 'asset-old',
      fileUrl: '/uploads/x.mp3',
      durationMs: 3000,
      metadata: { alignment },
    };
    const { service, ledger, elevenLabs, executions } = setup({ cached });
    const result = await service.synthesizeBeat(req);
    expect(elevenLabs.synthesizeWithTimestamps).not.toHaveBeenCalled();
    expect(result).toMatchObject({ assetId: 'asset-old', cached: true, usd: 0, durationMs: 3000 });
    expect(ledger.recordPaidCall).toHaveBeenCalledWith(
      expect.objectContaining({ estimatedUsd: 0, meta: expect.objectContaining({ cached: true }) }),
    );
    expect(ledger.settlePaidCall).toHaveBeenCalledWith('call-1', {
      result: 'ok',
      actualUsd: 0,
      costSource: 'tariff',
    });
    expect(executions.finish).toHaveBeenCalledWith('ex-1', 'skipped_cached', {
      resultAssetId: 'asset-old',
    });
  });

  it('regerar a fala (fresh) ignora o cache e abre execução nova', async () => {
    process.env.MC_PIPELINE_PROVIDER = 'real';
    const cached = { id: 'asset-old', fileUrl: '/x.mp3', durationMs: 3000, metadata: {} };
    const { service, elevenLabs, executions } = setup({ cached });
    await service.synthesizeBeat({ ...req, fresh: true });
    expect(elevenLabs.synthesizeWithTimestamps).toHaveBeenCalledTimes(1);
    expect(executions.begin).toHaveBeenCalledWith(expect.objectContaining({ fresh: true }));
  });

  it('voz sem cota: ledger fecha como recusada (sem cobrança), execução falha e o erro sobe', async () => {
    process.env.MC_PIPELINE_PROVIDER = 'real';
    const { service, ledger, executions } = setup({
      error: new TerminalProviderError('sem saldo', 'quota'),
    });
    await expect(service.synthesizeBeat(req)).rejects.toMatchObject({ code: 'quota' });
    expect(ledger.settlePaidCall).toHaveBeenCalledWith(
      'call-1',
      expect.objectContaining({ result: 'refused', failureCode: 'quota' }),
    );
    expect(executions.finish).toHaveBeenCalledWith(
      'ex-1',
      'failed',
      expect.objectContaining({ errorCode: 'quota' }),
    );
  });

  it('mock: sem fornecedor e sem ledger (custo zero)', async () => {
    process.env.MC_PIPELINE_PROVIDER = 'mock';
    const { service, ledger, elevenLabs } = setup();
    const result = await service.synthesizeBeat(req);
    expect(elevenLabs.synthesizeWithTimestamps).not.toHaveBeenCalled();
    expect(ledger.recordPaidCall).not.toHaveBeenCalled();
    expect(result).toMatchObject({ cached: false, usd: 0 });
  });

  it('o hash muda com a voz, o perfil de entrega e o texto', () => {
    const base = beatTtsHash(req);
    expect(beatTtsHash({ ...req, voiceId: 'outra' })).not.toBe(base);
    expect(beatTtsHash({ ...req, ttsText: req.ttsText + '!' })).not.toBe(base);
    expect(beatTtsHash({ ...req, delivery: { ...delivery, speed: 1.1 } })).not.toBe(base);
  });
});
