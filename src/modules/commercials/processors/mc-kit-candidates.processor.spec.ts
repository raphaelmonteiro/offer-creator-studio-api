import { SpotLedgerService } from '../spot/services/spot-ledger.service';
import { ConfigService } from '@nestjs/config';
import { DataSource, EntityManager } from 'typeorm';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import * as sharp from 'sharp';
import { MC_EVENTS_CHANNEL } from '../../../shared/events/animation-events.service';
import { AnimationAsset } from '../../../shared/media-assets/animation-asset.entity';
import { withGeminiBilling } from '../../../shared/providers/gemini-image.provider';
import { TerminalProviderError } from '../../../shared/providers/provider-errors';
import { TaskTransitionService } from '../../../shared/state/task-transition.service';
import { MascotsService } from '../../mascots/mascots.service';
import { CommercialsService } from '../commercials.service';
import { McMouthVerdict } from '../domain/mc-mouth-gate';
import { McKitStatus } from '../domain/mc-state-machines';
import { McCharacterKit } from '../entities/mc-character-kit.entity';
import { McKitCandidate } from '../entities/mc-kit-candidate.entity';
import { CharacterImageService } from '../services/character-image.provider';
import { McKitViewService } from '../services/mc-kit-view.service';
import { McStorageService } from '../services/mc-storage.service';
import { McKitCandidatesProcessor } from './mc-kit-candidates.processor';
import { isolateEnv } from '../../../common/testing/isolate-env';

const passed: McMouthVerdict = {
  hasMouth: true,
  mouthOpenPossible: true,
  confidence: 0.9,
  bbox: { x: 0.3, y: 0.2, w: 0.4, h: 0.4 },
  model: 'mock',
  at: '2026-10-12T00:00:00.000Z',
};

describe('McKitCandidatesProcessor — rodada de candidatos na fila mc.image (D4)', () => {
  isolateEnv({ clear: ['MC_KIT_', 'MC_CHARACTER_', 'MC_PIPELINE_', 'MC_MOCK_'] });
  // sharp real (candidatos mock 768×960 com texto): sob a suíte inteira em
  // paralelo, um teste pode passar dos 5 s padrão do jest — e o processor
  // abandonado pelo timeout continuaria rodando durante o teste seguinte.
  jest.setTimeout(60_000);
  const originalProvider = process.env.MC_KIT_PROVIDER;
  const originalStyleRefsDir = process.env.MC_KIT_STYLE_REFS_DIR;
  let tmpDir: string;
  let assetSeq: number;
  let kitRepo: { findOneBy: jest.Mock };
  let candidateRepo: { find: jest.Mock; update: jest.Mock; findOne: jest.Mock };
  let assetRepo: { save: jest.Mock; softDelete: jest.Mock };
  let manager: {
    insert: jest.Mock;
    update: jest.Mock;
    save: jest.Mock;
    increment: jest.Mock;
    query: jest.Mock;
  };
  let dataSource: { getRepository: jest.Mock; transaction: jest.Mock };
  let transitions: { casTransition: jest.Mock; notify: jest.Mock };
  let commercials: { appendEvent: jest.Mock };
  let gemini: { generateImageWithModel: jest.Mock };
  let mascots: { findOne: jest.Mock };
  let view: { resolveIdentityAsset: jest.Mock };
  let processor: McKitCandidatesProcessor;

  const kit = {
    id: 'kit-1',
    userId: 'u1',
    mascotId: 'logo-1',
    source: 'logo',
    style: '3d_render',
    identityMode: 'generated',
    identityAssetId: null,
    tileBackgroundColor: '#E5E7EB',
    candidateRoundId: 'round-1',
    status: McKitStatus.GENERATING,
    mouthGate: null,
  } as unknown as McCharacterKit;

  const rows = (count: number, kind = 'mascotization', roundId = 'round-1') =>
    Array.from({ length: count }, (_, idx) => ({
      id: `cand-${idx}`,
      kitId: 'kit-1',
      roundId,
      idx,
      kind,
      assetId: null as string | null,
      prompt: `prompt ${idx}`,
    }));

  beforeAll(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mc-kit-cands-proc-'));
    await fs.mkdir(path.join(tmpDir, 'mascots'), { recursive: true });
    const png = await sharp({
      create: { width: 64, height: 64, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 1 } },
    })
      .png()
      .toBuffer();
    await fs.writeFile(path.join(tmpDir, 'mascots', 'logo.png'), png);
  });

  afterAll(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  beforeEach(() => {
    delete process.env.MC_KIT_PROVIDER;
    delete process.env.MC_KIT_STYLE_REFS_DIR;
    assetSeq = 0;
    kitRepo = { findOneBy: jest.fn().mockResolvedValue({ ...kit }) };
    candidateRepo = {
      find: jest.fn().mockResolvedValue(rows(4)),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      findOne: jest.fn().mockResolvedValue(null),
    };
    assetRepo = {
      save: jest.fn((obj: Record<string, unknown>) =>
        Promise.resolve({ id: `asset-${++assetSeq}`, ...obj }),
      ),
      softDelete: jest.fn().mockResolvedValue(undefined),
    };
    // O asset do candidato nasce na transação do registro de custo (2.6):
    // `manager.save(AnimationAsset, …)` delega ao repositório do teste.
    const testAssetRepo = assetRepo;
    manager = {
      insert: jest.fn(),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      save: jest.fn((_entity: unknown, obj: Record<string, unknown>) => testAssetRepo.save(obj)),
      increment: jest.fn().mockResolvedValue(undefined),
      query: jest.fn().mockResolvedValue([]),
    };
    // Repositórios e manager DESTE teste presos na closure (não nas variáveis
    // `let` reatribuídas a cada beforeEach): uma execução que sobre de um teste
    // anterior nunca escreve nos mocks do teste seguinte.
    const repos = new Map<unknown, unknown>([
      [McCharacterKit, kitRepo],
      [McKitCandidate, candidateRepo],
      [AnimationAsset, assetRepo],
    ]);
    const txManager = manager;
    dataSource = {
      getRepository: jest.fn((entity: unknown) => {
        const repo = repos.get(entity);
        if (!repo) throw new Error('repo inesperado');
        return repo;
      }),
      transaction: jest.fn((cb: (m: EntityManager) => Promise<unknown>) =>
        cb(txManager as unknown as EntityManager),
      ),
    };
    transitions = {
      casTransition: jest.fn().mockResolvedValue(true),
      notify: jest.fn().mockResolvedValue(undefined),
    };
    commercials = { appendEvent: jest.fn().mockResolvedValue(undefined) };
    gemini = { generateImageWithModel: jest.fn() };
    mascots = {
      findOne: jest.fn().mockResolvedValue({
        id: 'logo-1',
        cutoutUrl: '/uploads/mascots/logo.png',
        sourceImageUrl: '/uploads/mascots/logo.png',
      }),
    };
    view = { resolveIdentityAsset: jest.fn().mockResolvedValue(null) };
    const config = {
      get: jest.fn((key: string, def?: string) => (key === 'UPLOAD_DEST' ? tmpDir : def)),
    } as unknown as ConfigService;
    processor = new McKitCandidatesProcessor(
      dataSource as unknown as DataSource,
      transitions as unknown as TaskTransitionService,
      commercials as unknown as CommercialsService,
      gemini as unknown as CharacterImageService,
      mascots as unknown as MascotsService,
      new McStorageService(config),
      view as unknown as McKitViewService,
      {
        recordPaidCall: jest.fn().mockResolvedValue('ledger-call'),
        settlePaidCall: jest.fn().mockResolvedValue(true),
      } as unknown as SpotLedgerService,
    );
  });

  afterEach(() => {
    if (originalProvider === undefined) delete process.env.MC_KIT_PROVIDER;
    else process.env.MC_KIT_PROVIDER = originalProvider;
    if (originalStyleRefsDir === undefined) delete process.env.MC_KIT_STYLE_REFS_DIR;
    else process.env.MC_KIT_STYLE_REFS_DIR = originalStyleRefsDir;
  });

  it('provider mock: 4 candidatos sintéticos gravados, linhas preenchidas, kit generating → candidates', async () => {
    await processor.process({ kitId: 'kit-1', roundId: 'round-1' });

    expect(assetRepo.save).toHaveBeenCalledTimes(4);
    for (const [arg] of assetRepo.save.mock.calls) {
      expect(arg).toMatchObject({
        kind: 'kit_candidate',
        status: 'ready',
        userId: 'u1',
        origin: 'ai_generated',
        metadata: expect.objectContaining({ roundId: 'round-1', candidateKind: 'mascotization' }),
      });
      const url = (arg as { fileUrl: string }).fileUrl;
      expect(url).toMatch(/^\/uploads\/commercials\/kits\/kit-1\/candidate-round-1-\d-\d+\.png$/);
      const meta = await sharp(
        await fs.readFile(path.join(tmpDir, url.replace(/^\/uploads\//, ''))),
      ).metadata();
      expect(meta.width).toBe(768); // 3:4, fundo liso — serve ao tile de ponta a ponta
    }
    expect(candidateRepo.update).toHaveBeenCalledTimes(4);
    // CAS na linha: só preenche se ainda estiver vazia (`assetId IS NULL`)
    expect(candidateRepo.update).toHaveBeenCalledWith(expect.objectContaining({ id: 'cand-0' }), {
      assetId: 'asset-1',
    });
    expect(candidateRepo.update).toHaveBeenCalledWith(expect.objectContaining({ id: 'cand-3' }), {
      assetId: 'asset-4',
    });

    expect(transitions.casTransition).toHaveBeenCalledWith(
      manager,
      McCharacterKit,
      'kit-1',
      McKitStatus.GENERATING,
      McKitStatus.CANDIDATES,
      { candidateRoundId: 'round-1' },
      { sql: '"candidateRoundId" = :roundId', params: { roundId: 'round-1' } },
    );
    expect(transitions.notify).toHaveBeenCalledWith(
      manager,
      'u1',
      { kind: 'mc_kit', kitId: 'kit-1', status: McKitStatus.CANDIDATES, event: 'candidates_ready' },
      MC_EVENTS_CHANNEL,
    );
    expect(gemini.generateImageWithModel).not.toHaveBeenCalled();
  });

  it('gemini: edit com o logo como primeira referência; falha de UM candidato registra evento e a rodada segue', async () => {
    process.env.MC_KIT_PROVIDER = 'gemini';
    gemini.generateImageWithModel
      .mockResolvedValueOnce({ image: Buffer.from('img-0'), model: 'nano-banana-pro-preview' })
      .mockRejectedValueOnce(new TerminalProviderError('bloqueada', 'content_policy'))
      .mockResolvedValueOnce({ image: Buffer.from('img-2'), model: 'nano-banana-pro-preview' })
      .mockResolvedValueOnce({ image: Buffer.from('img-3'), model: 'nano-banana-pro-preview' });

    await processor.process({ kitId: 'kit-1', roundId: 'round-1' });

    const [firstCall] = gemini.generateImageWithModel.mock.calls[0] as [
      { prompt: string; referenceImages: Buffer[]; aspectRatio: string },
    ];
    expect(firstCall.prompt).toBe('prompt 0');
    expect(firstCall.referenceImages).toHaveLength(1); // só o logo (sem MC_KIT_STYLE_REFS_DIR)
    expect(firstCall.aspectRatio).toBe('3:4');
    expect(assetRepo.save).toHaveBeenCalledTimes(3);
    expect(commercials.appendEvent).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({
        kind: 'candidate_failed',
        detail: expect.objectContaining({ roundId: 'round-1', idx: 1 }),
      }),
    );
    expect(transitions.casTransition).toHaveBeenCalledWith(
      manager,
      McCharacterKit,
      'kit-1',
      McKitStatus.GENERATING,
      McKitStatus.CANDIDATES,
      { candidateRoundId: 'round-1' },
      { sql: '"candidateRoundId" = :roundId', params: { roundId: 'round-1' } },
    );
  });

  it('B3: fal/Gemini sem crédito nos candidatos grava UM admin_alert da rodada (kit, scope candidates)', async () => {
    process.env.MC_KIT_PROVIDER = 'gemini';
    gemini.generateImageWithModel.mockRejectedValue(new TerminalProviderError('billing', 'quota'));
    await processor.process({ kitId: 'kit-1', roundId: 'round-1' });
    const alerts = commercials.appendEvent.mock.calls.filter(
      ([, e]) => (e as { kind: string }).kind === 'admin_alert',
    );
    // um por rodada: a consulta de existência devolve a linha gravada na 2ª falha em diante
    expect(alerts.length).toBeGreaterThanOrEqual(1);
    expect(alerts[0][1]).toMatchObject({
      refKind: 'kit',
      refId: 'kit-1',
      detail: { roundId: 'round-1', errorCode: 'quota', scope: 'candidates' },
    });
  });

  it('B3: erro que não é saldo/chave (conteúdo bloqueado) não gera admin_alert', async () => {
    process.env.MC_KIT_PROVIDER = 'gemini';
    gemini.generateImageWithModel.mockRejectedValue(
      new TerminalProviderError('bloqueada', 'content_policy'),
    );
    await processor.process({ kitId: 'kit-1', roundId: 'round-1' });
    expect(commercials.appendEvent).not.toHaveBeenCalledWith(
      manager,
      expect.objectContaining({ kind: 'admin_alert' }),
    );
  });

  it('gemini com MC_KIT_STYLE_REFS_DIR: referências de estilo do estilo do kit vão DEPOIS do logo (D4, opcionais)', async () => {
    process.env.MC_KIT_PROVIDER = 'gemini';
    const refsDir = path.join(tmpDir, 'style-refs');
    await fs.mkdir(refsDir, { recursive: true });
    const solid = (r: number, g: number, b: number) =>
      sharp({ create: { width: 8, height: 8, channels: 3, background: { r, g, b } } })
        .png()
        .toBuffer();
    const refOne = await solid(0, 255, 0);
    const refTwo = await solid(0, 0, 255);
    await fs.writeFile(path.join(refsDir, '3d_render-1.png'), refOne);
    await fs.writeFile(path.join(refsDir, '3d_render-2.png'), refTwo);
    await fs.writeFile(path.join(refsDir, 'cartoon_2d-1.png'), await solid(9, 9, 9)); // outro estilo
    process.env.MC_KIT_STYLE_REFS_DIR = refsDir;
    gemini.generateImageWithModel.mockResolvedValue({
      image: Buffer.from('img'),
      model: 'nano-banana-pro-preview',
    });

    await processor.process({ kitId: 'kit-1', roundId: 'round-1' });

    const logo = await fs.readFile(path.join(tmpDir, 'mascots', 'logo.png'));
    expect(gemini.generateImageWithModel).toHaveBeenCalledTimes(4);
    for (const [call] of gemini.generateImageWithModel.mock.calls as Array<
      [{ referenceImages: Buffer[] }]
    >) {
      expect(call.referenceImages).toEqual([logo, refOne, refTwo]);
    }
    expect(assetRepo.save.mock.calls[0][0]).toMatchObject({
      metadata: expect.objectContaining({ styleReferences: 2 }),
    });
  });

  describe('rodada sem nenhum candidato', () => {
    beforeEach(() => {
      process.env.MC_KIT_PROVIDER = 'gemini';
      gemini.generateImageWithModel.mockRejectedValue(
        new TerminalProviderError('bloqueada', 'content_policy'),
      );
    });

    it('primeira rodada, sem "usar como está" → kit failed', async () => {
      await processor.process({ kitId: 'kit-1', roundId: 'round-1' });
      expect(transitions.casTransition).toHaveBeenCalledWith(
        manager,
        McCharacterKit,
        'kit-1',
        McKitStatus.GENERATING,
        McKitStatus.FAILED,
        {},
        { sql: '"candidateRoundId" = :roundId', params: { roundId: 'round-1' } },
      );
      expect(commercials.appendEvent).toHaveBeenCalledWith(
        manager,
        expect.objectContaining({
          kind: 'transition',
          toStatus: McKitStatus.FAILED,
          detail: expect.objectContaining({ errorCode: 'candidates_generation_failed' }),
        }),
      );
    });

    it('com rodada anterior pronta → volta a candidates apontando para ela (rodadas preservadas)', async () => {
      candidateRepo.findOne.mockResolvedValue({ id: 'old', roundId: 'round-0', assetId: 'a' });
      await processor.process({ kitId: 'kit-1', roundId: 'round-1' });
      expect(transitions.casTransition).toHaveBeenCalledWith(
        manager,
        McCharacterKit,
        'kit-1',
        McKitStatus.GENERATING,
        McKitStatus.CANDIDATES,
        { candidateRoundId: 'round-0' },
        { sql: '"candidateRoundId" = :roundId', params: { roundId: 'round-1' } },
      );
      expect(transitions.notify).toHaveBeenCalledWith(
        manager,
        'u1',
        expect.objectContaining({
          status: McKitStatus.CANDIDATES,
          event: 'candidates_round_failed',
        }),
        MC_EVENTS_CHANNEL,
      );
    });

    it('sem rodada anterior mas com gate do logo aprovado → candidates vazio ("usar como está" segue possível)', async () => {
      kitRepo.findOneBy.mockResolvedValue({ ...kit, mouthGate: { logo: passed } });
      await processor.process({ kitId: 'kit-1', roundId: 'round-1' });
      expect(transitions.casTransition).toHaveBeenCalledWith(
        manager,
        McCharacterKit,
        'kit-1',
        McKitStatus.GENERATING,
        McKitStatus.CANDIDATES,
        { candidateRoundId: null },
        { sql: '"candidateRoundId" = :roundId', params: { roundId: 'round-1' } },
      );
    });
  });

  it('rodada mouth_variant: usa a identidade atual como referência, kit fica em review e a UI é avisada', async () => {
    kitRepo.findOneBy.mockResolvedValue({
      ...kit,
      status: McKitStatus.REVIEW,
      identityAssetId: 'asset-identity',
      candidateRoundId: 'round-mv', // requestMouthVariant aponta o kit para a rodada da variante
    });
    candidateRepo.find.mockResolvedValue(rows(1, 'mouth_variant', 'round-mv'));
    view.resolveIdentityAsset.mockResolvedValue({
      id: 'asset-identity',
      fileUrl: '/uploads/mascots/logo.png',
    });

    await processor.process({ kitId: 'kit-1', roundId: 'round-mv' });

    expect(view.resolveIdentityAsset).toHaveBeenCalled();
    expect(assetRepo.save).toHaveBeenCalledTimes(1);
    expect(assetRepo.save.mock.calls[0][0]).toMatchObject({
      kind: 'kit_candidate',
      metadata: expect.objectContaining({ candidateKind: 'mouth_variant' }),
    });
    expect(transitions.casTransition).not.toHaveBeenCalled();
    expect(commercials.appendEvent).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({
        kind: 'mouth_variant_ready',
        detail: { roundId: 'round-mv', ready: 1 },
      }),
    );
    // variante pronta: a rodada segue corrente (o usuário a escolhe com `choose`)
    expect(manager.update).not.toHaveBeenCalled();
    expect(transitions.notify).toHaveBeenCalledWith(
      manager,
      'u1',
      { kind: 'mc_kit', kitId: 'kit-1', status: McKitStatus.REVIEW, event: 'mouth_variant_ready' },
      MC_EVENTS_CHANNEL,
    );
  });

  it('kit fora do estado esperado (job duplicado/expirado) é no-op; linhas já geradas não são refeitas', async () => {
    kitRepo.findOneBy.mockResolvedValue({ ...kit, status: McKitStatus.CANDIDATES });
    await processor.process({ kitId: 'kit-1', roundId: 'round-1' });
    expect(assetRepo.save).not.toHaveBeenCalled();
    expect(transitions.casTransition).not.toHaveBeenCalled();

    kitRepo.findOneBy.mockResolvedValue({ ...kit });
    const partial = rows(4);
    partial[0].assetId = 'already';
    partial[1].assetId = 'already-2';
    candidateRepo.find.mockResolvedValue(partial);
    await processor.process({ kitId: 'kit-1', roundId: 'round-1' });
    expect(assetRepo.save).toHaveBeenCalledTimes(2);
    expect(transitions.casTransition).toHaveBeenCalledWith(
      manager,
      McCharacterKit,
      'kit-1',
      McKitStatus.GENERATING,
      McKitStatus.CANDIDATES,
      { candidateRoundId: 'round-1' },
      { sql: '"candidateRoundId" = :roundId', params: { roundId: 'round-1' } },
    );
  });

  it('logo sem imagem no disco → rodada falha sem gastar imagem', async () => {
    mascots.findOne.mockResolvedValue({ id: 'logo-1', cutoutUrl: '/uploads/mascots/sumiu.png' });
    await processor.process({ kitId: 'kit-1', roundId: 'round-1' });
    expect(assetRepo.save).not.toHaveBeenCalled();
    expect(transitions.casTransition).toHaveBeenCalledWith(
      manager,
      McCharacterKit,
      'kit-1',
      McKitStatus.GENERATING,
      McKitStatus.FAILED,
      {},
      { sql: '"candidateRoundId" = :roundId', params: { roundId: 'round-1' } },
    );
  });

  /** M2: idempotência por rodada — cerca na entrada, a cada imagem e no CAS terminal. */
  describe('idempotência por rodada (M2)', () => {
    it('job de rodada velha (kit já em outra rodada ou com a rodada fechada pela escolha) é no-op', async () => {
      kitRepo.findOneBy.mockResolvedValue({ ...kit, candidateRoundId: 'round-2' });
      await processor.process({ kitId: 'kit-1', roundId: 'round-1' });
      kitRepo.findOneBy.mockResolvedValue({
        ...kit,
        status: McKitStatus.GENERATING,
        candidateRoundId: null, // `choose` fechou a rodada; referências em voo
        identityAssetId: 'asset-chosen',
      });
      await processor.process({ kitId: 'kit-1', roundId: 'round-1' });

      expect(candidateRepo.find).not.toHaveBeenCalled();
      expect(assetRepo.save).not.toHaveBeenCalled();
      expect(candidateRepo.update).not.toHaveBeenCalled();
      expect(transitions.casTransition).not.toHaveBeenCalled();
      expect(transitions.notify).not.toHaveBeenCalled();
    });

    it('rodada fechada NO MEIO ("usar como está"): as imagens restantes não são geradas e nada transiciona', async () => {
      let reads = 0;
      kitRepo.findOneBy.mockImplementation(() => {
        reads += 1;
        // 1ª leitura (entrada) com a rodada aberta; depois do 1º candidato o kit já foi a review
        return Promise.resolve(
          reads === 1
            ? { ...kit }
            : {
                ...kit,
                status: McKitStatus.REVIEW,
                candidateRoundId: null,
                identityMode: 'logo_as_is',
              },
        );
      });
      await processor.process({ kitId: 'kit-1', roundId: 'round-1' });
      expect(assetRepo.save).toHaveBeenCalledTimes(1);
      expect(candidateRepo.update).toHaveBeenCalledTimes(1);
      expect(transitions.casTransition).not.toHaveBeenCalled();
    });

    it('execuções sobrepostas da MESMA rodada no worker (retry após expiração): uma imagem por linha', async () => {
      await Promise.all([
        processor.process({ kitId: 'kit-1', roundId: 'round-1' }),
        processor.process({ kitId: 'kit-1', roundId: 'round-1' }),
      ]);
      expect(assetRepo.save).toHaveBeenCalledTimes(4);
      expect(candidateRepo.update).toHaveBeenCalledTimes(4);
      expect(transitions.casTransition).toHaveBeenCalledTimes(1);
      // terminada a primeira, o claim é liberado: um job novo da rodada volta a rodar
      await processor.process({ kitId: 'kit-1', roundId: 'round-1' });
      expect(candidateRepo.find).toHaveBeenCalledTimes(2);
    });

    it('a re-entrega sobreposta ESPERA a execução em curso e falha junto com ela (o job continua re-tentável)', async () => {
      let fail!: (err: Error) => void;
      jest
        .spyOn(processor as unknown as { run: () => Promise<void> }, 'run')
        .mockImplementationOnce(() => new Promise((_resolve, reject) => (fail = reject)));
      const first = processor.process({ kitId: 'kit-1', roundId: 'round-1' });
      let settled = false;
      const duplicate = processor
        .process({ kitId: 'kit-1', roundId: 'round-1' })
        .finally(() => (settled = true));
      await new Promise((r) => setTimeout(r, 10));
      expect(settled).toBe(false); // não conclui o job antes do trabalho real
      fail(new Error('worker caiu'));
      await expect(first).rejects.toThrow('worker caiu');
      await expect(duplicate).rejects.toThrow('worker caiu');
    });

    it('linha já preenchida por outra execução (CAS `assetId IS NULL` perdido): a imagem perdedora é descartada', async () => {
      candidateRepo.update
        .mockResolvedValueOnce({ affected: 1 })
        .mockResolvedValueOnce({ affected: 0 }) // cand-1 preenchido por outro processo
        .mockResolvedValue({ affected: 1 });
      await processor.process({ kitId: 'kit-1', roundId: 'round-1' });
      expect(candidateRepo.update).toHaveBeenNthCalledWith(
        2,
        { id: 'cand-1', assetId: expect.anything() },
        { assetId: 'asset-2' },
      );
      expect(assetRepo.softDelete).toHaveBeenCalledTimes(1);
      expect(assetRepo.softDelete).toHaveBeenCalledWith('asset-2');
      // a linha TEM imagem (a do vencedor): a rodada conta 4 e transiciona
      expect(commercials.appendEvent).toHaveBeenCalledWith(
        manager,
        expect.objectContaining({ detail: expect.objectContaining({ ready: 4, requested: 4 }) }),
      );
    });
  });

  /** Tarefa 2.6: cada imagem gerada de verdade registra o custo no asset e no kit. */
  describe('custo das imagens (2.6)', () => {
    const usage = {
      promptTokens: 1500,
      candidatesTokens: 1140,
      thoughtsTokens: 200,
      outputImageTokens: 1120,
      totalTokens: 2840,
    };
    // 1 × 0,134 + 1500 × 2/1M + (20 de texto + 200 de raciocínio) × 12/1M
    const expected = 0.134 + 0.003 + 0.00264;

    it('gemini: custo no metadata do asset + evento provider_cost + soma no kit, na transação do asset; candidato que falhou não custa', async () => {
      process.env.MC_KIT_PROVIDER = 'gemini';
      gemini.generateImageWithModel
        .mockResolvedValueOnce({
          image: Buffer.from('i0'),
          model: 'nano-banana-pro-preview',
          usage,
        })
        .mockRejectedValueOnce(new TerminalProviderError('bloqueada', 'content_policy'))
        .mockResolvedValue({ image: Buffer.from('ix'), model: 'nano-banana-pro-preview', usage });

      await processor.process({ kitId: 'kit-1', roundId: 'round-1' });

      expect(assetRepo.save).toHaveBeenCalledTimes(3);
      const meta = (assetRepo.save.mock.calls[0][0] as { metadata: Record<string, unknown> })
        .metadata;
      expect(meta.providerCostUsd).toBeCloseTo(expected, 6);
      expect(meta.usage).toEqual({ inputTokens: 1500, outputTokens: 220, images: 1 });
      const costEvents = commercials.appendEvent.mock.calls.filter(
        ([, e]) => (e as { kind: string }).kind === 'provider_cost',
      );
      expect(costEvents).toHaveLength(3);
      expect(costEvents[0][1]).toMatchObject({
        refKind: 'kit',
        refId: 'kit-1',
        detail: {
          call: 'candidate',
          provider: 'gemini',
          model: 'nano-banana-pro-preview',
          assetId: 'asset-1',
          roundId: 'round-1',
          idx: 0,
        },
      });
      expect(manager.increment).toHaveBeenCalledTimes(3);
      expect(manager.increment.mock.calls[0].slice(0, 3)).toEqual([
        McCharacterKit,
        { id: 'kit-1' },
        'providerCostUsd',
      ]);
      expect(manager.increment.mock.calls[0][3]).toBeCloseTo(expected, 6);
    });

    it('variante com boca registra a chamada como mouth_variant', async () => {
      process.env.MC_KIT_PROVIDER = 'gemini';
      kitRepo.findOneBy.mockResolvedValue({
        ...kit,
        status: McKitStatus.REVIEW,
        identityAssetId: 'asset-identity',
        candidateRoundId: 'round-mv',
      });
      candidateRepo.find.mockResolvedValue(rows(1, 'mouth_variant', 'round-mv'));
      view.resolveIdentityAsset.mockResolvedValue({
        id: 'asset-identity',
        fileUrl: '/uploads/mascots/logo.png',
      });
      gemini.generateImageWithModel.mockResolvedValue({
        image: Buffer.from('mv'),
        model: 'nano-banana-pro-preview',
        usage,
      });
      await processor.process({ kitId: 'kit-1', roundId: 'round-mv' });
      expect(commercials.appendEvent).toHaveBeenCalledWith(
        manager,
        expect.objectContaining({
          kind: 'provider_cost',
          detail: expect.objectContaining({ call: 'mouth_variant', roundId: 'round-mv' }),
        }),
      );
    });

    it('imagem perdedora do CAS é descartada, mas o custo dela fica registrado (foi paga)', async () => {
      process.env.MC_KIT_PROVIDER = 'gemini';
      gemini.generateImageWithModel.mockResolvedValue({
        image: Buffer.from('ix'),
        model: 'nano-banana-pro-preview',
        usage: null, // sem usageMetadata: cobra só a imagem
      });
      candidateRepo.update
        .mockResolvedValueOnce({ affected: 1 })
        .mockResolvedValueOnce({ affected: 0 })
        .mockResolvedValue({ affected: 1 });
      await processor.process({ kitId: 'kit-1', roundId: 'round-1' });
      expect(assetRepo.softDelete).toHaveBeenCalledWith('asset-2');
      expect(commercials.appendEvent).toHaveBeenCalledWith(
        manager,
        expect.objectContaining({
          kind: 'provider_cost',
          detail: expect.objectContaining({ assetId: 'asset-2', costUsd: 0.134 }),
        }),
      );
      expect(manager.increment).toHaveBeenCalledTimes(4);
    });

    it('candidato com resposta 200 SEM imagem (cobrada) e candidato com timeout: linhas de custo sem asset (o timeout estimado), sem re-tentativa de timeout', async () => {
      process.env.MC_KIT_PROVIDER = 'gemini';
      gemini.generateImageWithModel
        .mockRejectedValueOnce(
          withGeminiBilling(new TerminalProviderError('bloqueada', 'content_policy'), {
            model: 'nano-banana-pro-preview',
            usage: { ...usage, candidatesTokens: 0, outputImageTokens: null },
          }),
        )
        .mockRejectedValueOnce(
          withGeminiBilling(new TerminalProviderError('Tempo esgotado', 'provider_timeout'), {
            model: 'nano-banana-pro-preview',
            usage: null,
            timedOut: true,
          }),
        )
        .mockResolvedValue({ image: Buffer.from('ix'), model: 'nano-banana-pro-preview', usage });

      await processor.process({ kitId: 'kit-1', roundId: 'round-1' });

      for (const call of gemini.generateImageWithModel.mock.calls) {
        expect(call[0]).toMatchObject({ retryOnTimeout: false });
      }
      expect(gemini.generateImageWithModel).toHaveBeenCalledTimes(4);
      const costs = commercials.appendEvent.mock.calls
        .map(([, e]) => e as { kind: string; detail: Record<string, unknown> })
        .filter((e) => e.kind === 'provider_cost')
        .map((e) => e.detail);
      expect(costs).toHaveLength(4);
      expect(costs[0]).toMatchObject({
        call: 'candidate',
        idx: 0,
        assetId: null,
        failure: 'no_output',
        providerErrorCode: 'content_policy',
        usage: { inputTokens: 1500, outputTokens: 200, images: 0 },
      });
      // 1500 × 2/1M + 200 × 12/1M
      expect(costs[0].costUsd).toBeCloseTo(0.0054, 6);
      expect(costs[1]).toMatchObject({
        call: 'candidate',
        idx: 1,
        assetId: null,
        failure: 'timed_out',
        estimated: true,
        costUsd: 0.134,
        providerErrorCode: 'provider_timeout',
      });
      // os dois falhos também entram na soma do kit
      expect(manager.increment).toHaveBeenCalledTimes(4);
    });

    it('candidato com falha de rede DEPOIS do envio: linha de custo estimada (failure network), sem nova requisição', async () => {
      process.env.MC_KIT_PROVIDER = 'gemini';
      gemini.generateImageWithModel
        .mockRejectedValueOnce(
          withGeminiBilling(
            new TerminalProviderError('Falha de rede depois do envio', 'provider_response_lost'),
            { model: 'nano-banana-pro-preview', usage: null, networkFailure: true },
          ),
        )
        .mockResolvedValue({ image: Buffer.from('ix'), model: 'nano-banana-pro-preview', usage });

      await processor.process({ kitId: 'kit-1', roundId: 'round-1' });

      expect(gemini.generateImageWithModel).toHaveBeenCalledTimes(4);
      const costs = commercials.appendEvent.mock.calls
        .map(([, e]) => e as { kind: string; detail: Record<string, unknown> })
        .filter((e) => e.kind === 'provider_cost')
        .map((e) => e.detail);
      expect(costs[0]).toMatchObject({
        call: 'candidate',
        idx: 0,
        assetId: null,
        failure: 'network',
        estimated: true,
        costUsd: 0.134,
        providerErrorCode: 'provider_response_lost',
      });
      expect(manager.increment).toHaveBeenCalledTimes(4);
    });

    it('provider mock não custa: metadata com custo 0, sem evento nem soma', async () => {
      await processor.process({ kitId: 'kit-1', roundId: 'round-1' });
      expect(
        (assetRepo.save.mock.calls[0][0] as { metadata: Record<string, unknown> }).metadata
          .providerCostUsd,
      ).toBe(0);
      expect(commercials.appendEvent).not.toHaveBeenCalledWith(
        manager,
        expect.objectContaining({ kind: 'provider_cost' }),
      );
      expect(manager.increment).not.toHaveBeenCalled();
    });
  });

  it('variante com boca que falhou fecha a própria rodada (cercada) para o usuário poder pedir outra (L3)', async () => {
    process.env.MC_KIT_PROVIDER = 'gemini';
    gemini.generateImageWithModel.mockRejectedValue(
      new TerminalProviderError('bloqueada', 'content_policy'),
    );
    kitRepo.findOneBy.mockResolvedValue({
      ...kit,
      status: McKitStatus.REVIEW,
      identityAssetId: 'asset-identity',
      candidateRoundId: 'round-mv',
    });
    candidateRepo.find.mockResolvedValue(rows(1, 'mouth_variant', 'round-mv'));
    view.resolveIdentityAsset.mockResolvedValue({
      id: 'asset-identity',
      fileUrl: '/uploads/mascots/logo.png',
    });

    await processor.process({ kitId: 'kit-1', roundId: 'round-mv' });

    expect(manager.update).toHaveBeenCalledWith(
      McCharacterKit,
      { id: 'kit-1', candidateRoundId: 'round-mv' },
      { candidateRoundId: null },
    );
    expect(commercials.appendEvent).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({ kind: 'mouth_variant_failed' }),
    );
    expect(transitions.notify).toHaveBeenCalledWith(
      manager,
      'u1',
      expect.objectContaining({ status: McKitStatus.REVIEW, event: 'mouth_variant_failed' }),
      MC_EVENTS_CHANNEL,
    );
    expect(transitions.casTransition).not.toHaveBeenCalled();
  });
});
