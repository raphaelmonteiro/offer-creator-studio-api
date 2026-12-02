import { DataSource } from 'typeorm';
import { TerminalProviderError } from '../../../../shared/providers/provider-errors';
import { CommercialsService } from '../../commercials.service';
import { McCharacterKit } from '../../entities/mc-character-kit.entity';
import { McKitCandidate } from '../../entities/mc-kit-candidate.entity';
import { CharacterImageService } from '../../services/character-image.provider';
import { McKitViewService } from '../../services/mc-kit-view.service';
import { McStorageService } from '../../services/mc-storage.service';
import { McCharacterBibleVersion } from '../entities/mc-character-bible-version.entity';
import { SpotLedgerService } from '../services/spot-ledger.service';
import { BibleMasterViewProcessor } from './bible-master-view.processor';

const ROUND = 'round-1';
const bible = { id: 'bv1', kitId: 'k1', userId: 'u1', masterViewRoundId: ROUND };
const kit = { id: 'k1', userId: 'u1', source: 'mascot' };

function build(images: jest.Mock, rowsIn?: Array<Record<string, unknown>>) {
  const rows =
    rowsIn ??
    [0, 1, 2].map((idx) => ({
      id: `c${idx}`,
      idx,
      roundId: ROUND,
      kind: 'master_view',
      prompt: 'p',
      assetId: null,
    }));
  const events: Array<Record<string, unknown>> = [];
  const manager = {
    save: jest.fn(async (_e: unknown, row: Record<string, unknown>) => ({
      id: `asset-${rows.filter((r) => r.assetId).length + 1}`,
      ...row,
    })),
    update: jest.fn(async (_e: unknown, where: { id: string }, patch: Record<string, unknown>) => {
      const row = rows.find((r) => r.id === where.id);
      if (row && !row.assetId) Object.assign(row, patch);
      return { affected: row ? 1 : 0 };
    }),
    softDelete: jest.fn(),
    increment: jest.fn(),
  };
  const repos = new Map<unknown, unknown>([
    [McCharacterBibleVersion, { findOneBy: async () => bible }],
    [McCharacterKit, { findOneBy: async () => kit }],
    [
      McKitCandidate,
      {
        find: async () => rows,
        count: async ({ where }: { where: { assetId?: unknown } }) =>
          where.assetId ? rows.filter((r) => !r.assetId).length : rows.length,
      },
    ],
  ]);
  const dataSource = {
    getRepository: (e: unknown) => repos.get(e),
    transaction: (fn: (m: unknown) => unknown) => fn(manager),
  } as unknown as DataSource;
  const commercials = {
    appendEvent: jest.fn(async (_m: unknown, e: Record<string, unknown>) => void events.push(e)),
  };
  const ledger = {
    recordPaidCall: jest.fn().mockResolvedValue('call'),
    settlePaidCall: jest.fn().mockResolvedValue(true),
  };
  const storage = {
    saveFile: jest.fn().mockResolvedValue('/uploads/x.png'),
    readUploadsFile: jest.fn().mockResolvedValue(Buffer.from('ref')),
  };
  const view = {
    resolveIdentityAsset: jest.fn().mockResolvedValue({ fileUrl: '/uploads/id.png' }),
  };
  const processor = new BibleMasterViewProcessor(
    dataSource,
    commercials as unknown as CommercialsService,
    { generateImageWithModel: images } as unknown as CharacterImageService,
    storage as unknown as McStorageService,
    view as unknown as McKitViewService,
    ledger as unknown as SpotLedgerService,
  );
  return { processor, rows, events, ledger, images };
}

const job = { kitId: 'k1', bibleVersionId: 'bv1', roundId: ROUND };
const png = {
  image: Buffer.from('png'),
  model: 'openai/gpt-image-2.5/flare/edit',
  billableUnits: 0.05,
  requestId: 'r',
  callUsage: { inputTokens: 0, outputTokens: 0, images: 1 },
};

describe('BibleMasterViewProcessor', () => {
  const prev = process.env.MC_KIT_IMAGE_PROVIDER;
  afterEach(() => {
    if (prev === undefined) delete process.env.MC_KIT_IMAGE_PROVIDER;
    else process.env.MC_KIT_IMAGE_PROVIDER = prev;
  });

  it('fal: gera os 3 em série, cada um com linha image no ledger ligada à versão; fecha com master_view_done', async () => {
    process.env.MC_KIT_IMAGE_PROVIDER = 'fal';
    const { processor, rows, events, ledger, images } = build(jest.fn().mockResolvedValue(png));
    await processor.process(job);
    expect(images).toHaveBeenCalledTimes(3);
    expect(rows.every((r) => r.assetId)).toBe(true);
    expect(ledger.recordPaidCall).toHaveBeenCalledTimes(3);
    expect(ledger.recordPaidCall).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'image',
        provider: 'fal',
        links: { kitId: 'k1', bibleVersionId: 'bv1' },
      }),
    );
    expect(events.map((e) => e.kind)).toEqual(
      expect.arrayContaining(['provider_cost', 'master_view_done']),
    );
    expect(events.find((e) => e.kind === 'master_view_done')?.detail).toMatchObject({
      ready: 3,
      requested: 3,
    });
    expect(events.some((e) => e.kind === 'admin_alert')).toBe(false);
  });

  it('sem saldo na 2ª imagem: para (a 3ª nunca é pedida), mantém a 1ª, um admin_alert, done com ready 1', async () => {
    process.env.MC_KIT_IMAGE_PROVIDER = 'fal';
    const images = jest
      .fn()
      .mockResolvedValueOnce(png)
      .mockRejectedValueOnce(new TerminalProviderError('HTTP 403: Exhausted balance', 'quota'));
    const { processor, rows, events, ledger } = build(images);
    await processor.process(job);
    expect(images).toHaveBeenCalledTimes(2);
    expect(rows.map((r) => !!r.assetId)).toEqual([true, false, false]);
    expect(events.filter((e) => e.kind === 'admin_alert')).toHaveLength(1);
    expect(events.find((e) => e.kind === 'master_view_done')?.detail).toMatchObject({
      ready: 1,
      requested: 3,
      stopped: 'quota',
    });
    expect(ledger.settlePaidCall).toHaveBeenLastCalledWith('call', {
      result: 'refused',
      failureCode: 'quota',
    });
  });

  it('mock: sem chamada paga e sem ledger', async () => {
    process.env.MC_KIT_IMAGE_PROVIDER = 'mock';
    const { processor, rows, ledger, images } = build(jest.fn());
    await processor.process(job);
    expect(images).not.toHaveBeenCalled();
    expect(ledger.recordPaidCall).not.toHaveBeenCalled();
    expect(rows.every((r) => r.assetId)).toBe(true);
  });

  it('job duplicado: linhas já geradas não são pedidas de novo; rodada que não é a corrente é no-op', async () => {
    process.env.MC_KIT_IMAGE_PROVIDER = 'fal';
    const done = [0, 1, 2].map((idx) => ({
      id: `c${idx}`,
      idx,
      roundId: ROUND,
      kind: 'master_view',
      prompt: 'p',
      assetId: `a${idx}`,
    }));
    const dup = build(jest.fn(), done);
    await dup.processor.process(job);
    expect(dup.images).not.toHaveBeenCalled();
    const stale = build(jest.fn());
    await stale.processor.process({ ...job, roundId: 'outra' });
    expect(stale.images).not.toHaveBeenCalled();
    expect(stale.events).toHaveLength(0);
  });
});
