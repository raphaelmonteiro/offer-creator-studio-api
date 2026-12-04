import { randomUUID } from 'crypto';
import type {
  SceneGenerateInput,
  SceneImageProvider,
} from '../../../template-scenes/providers/scene-image-provider';
import { SpotBackgroundFilesService } from '../services/spot-background-files.service';
import { processorWorld, ProcessorWorld } from './spot-background.testutil';

/** O provedor do mock que roda `during` antes de devolver a imagem (a corrida: a geração fecha ou some no meio da chamada). */
const racing =
  (during: () => void) =>
  (mock: SceneImageProvider): SceneImageProvider => ({
    name: 'openai',
    edit: mock.edit.bind(mock),
    generate: jest.fn(async (input: SceneGenerateInput) => {
      const result = await mock.generate(input);
      during();
      return { ...result, costUsd: null };
    }),
  });

describe('SpotBackgroundProcessor (job repetido e corridas)', () => {
  let world: ProcessorWorld;
  afterEach(() => world.cleanup());

  it('job entregue de novo depois de pronto, falho ou sem a linha não chama o provedor nem abre outra linha', async () => {
    world = await processorWorld();
    const ready = world.seed({ status: 'ready' });
    const failed = world.seed({ status: 'failed', failureCode: 'PROVIDER_ERROR' });

    await world.processor.process({ backgroundId: ready.id });
    await world.processor.process({ backgroundId: failed.id });
    await world.processor.process({ backgroundId: randomUUID() });

    expect(world.provider.generate).not.toHaveBeenCalled();
    expect(world.ledger).toEqual([]);
    expect(world.rows.map((row) => row.status)).toEqual(['ready', 'failed']);
  });

  it('o mesmo job duas vezes seguidas: o provedor é chamado uma vez e o ledger tem uma linha', async () => {
    world = await processorWorld();
    const row = world.seed();

    await world.processor.process({ backgroundId: row.id });
    await world.processor.process({ backgroundId: row.id });

    expect(world.provider.generate).toHaveBeenCalledTimes(1);
    expect(world.ledger).toHaveLength(1);
    expect(world.rows[0].status).toBe('ready');
  });

  it('dois consumidores ao mesmo tempo: só quem grava a marca primeiro chama o provedor', async () => {
    world = await processorWorld();
    const row = world.seed();

    await Promise.all([
      world.processor.process({ backgroundId: row.id }),
      world.processor.process({ backgroundId: row.id }),
    ]);

    expect(world.provider.generate).toHaveBeenCalledTimes(1);
    expect(world.ledger).toHaveLength(1);
    expect(world.rows[0].status).toBe('ready');
  });

  it('o worker caiu depois da marca e da linha do ledger: o job repetido não chama, marca PROVIDER_RESPONSE_LOST e fecha a mesma linha como cobrada', async () => {
    world = await processorWorld();
    const lineId = randomUUID();
    const row = world.seed({
      paidCallStartedAt: new Date(),
      ledgerCallId: lineId,
      provider: 'openai',
      model: 'gpt-image-2.6-sunburst',
      estimatedUsd: 0.13,
    });
    world.ledger.push({
      id: lineId,
      input: {
        userId: row.userId,
        kind: 'image',
        provider: 'openai',
        model: 'm',
        estimatedUsd: 0.13,
        links: { executionId: row.id },
      },
      settle: null,
    });

    await world.processor.process({ backgroundId: row.id });

    expect(world.provider.generate).not.toHaveBeenCalled();
    expect(world.rows[0]).toMatchObject({
      status: 'failed',
      failureCode: 'PROVIDER_RESPONSE_LOST',
      actualUsd: 0.13,
    });
    expect(world.ledger).toHaveLength(1);
    expect(world.ledger[0].settle).toMatchObject({
      result: 'failed',
      failureCode: 'PROVIDER_RESPONSE_LOST',
      actualUsd: 0.13,
      costSource: 'estimated_rate',
    });
  });

  it('o worker caiu entre a marca e o ledger: o job repetido abre a linha que faltou e a fecha como cobrada', async () => {
    world = await processorWorld();
    const row = world.seed({
      paidCallStartedAt: new Date(),
      provider: 'openai',
      estimatedUsd: 0.13,
    });

    await world.processor.process({ backgroundId: row.id });

    expect(world.provider.generate).not.toHaveBeenCalled();
    expect(world.ledger).toHaveLength(1);
    expect(world.ledger[0].input).toMatchObject({
      links: { executionId: row.id },
      estimatedUsd: 0.13,
    });
    expect(world.ledger[0].settle).toMatchObject({
      failureCode: 'PROVIDER_RESPONSE_LOST',
      actualUsd: 0.13,
    });
  });

  it('a geração expirou (JOB_EXPIRED) antes da resposta: continua failed, nenhum arquivo é gravado e o custo fica no ledger', async () => {
    world = await processorWorld({
      wrap: racing(() =>
        Object.assign(world.rows[0], { status: 'failed', failureCode: 'JOB_EXPIRED' }),
      ),
    });
    const row = world.seed();

    await world.processor.process({ backgroundId: row.id });

    expect(world.rows[0]).toMatchObject({
      status: 'failed',
      failureCode: 'JOB_EXPIRED',
      imageUrl: null,
    });
    expect(await world.filesOf(row.draftId)).toEqual([]);
    expect(world.ledger).toHaveLength(1);
    expect(world.ledger[0].settle).toMatchObject({ result: 'ok', actualUsd: 0.13 });
  });

  it('o rascunho foi apagado durante a geração (a linha saiu em cascata): nenhum arquivo é gravado e o custo fica no ledger', async () => {
    world = await processorWorld({ wrap: racing(() => world.rows.splice(0, 1)) });
    const row = world.seed();

    await world.processor.process({ backgroundId: row.id });

    expect(world.rows).toEqual([]);
    expect(await world.filesOf(row.draftId)).toEqual([]);
    expect(world.ledger[0].settle).toMatchObject({ result: 'ok' });
  });

  it('a geração fecha entre o teste e a gravação: quem perdeu a corrida apaga os arquivos que gravou', async () => {
    class ClosingFiles extends SpotBackgroundFilesService {
      override async save(...args: Parameters<SpotBackgroundFilesService['save']>) {
        const urls = await super.save(...args);
        Object.assign(world.rows[0], { status: 'failed', failureCode: 'JOB_EXPIRED' });
        return urls;
      }
    }
    world = await processorWorld({ files: (storage) => new ClosingFiles(storage) });
    const row = world.seed();

    await world.processor.process({ backgroundId: row.id });

    expect(world.rows[0]).toMatchObject({ status: 'failed', failureCode: 'JOB_EXPIRED' });
    expect(await world.filesOf(row.draftId)).toEqual([]);
  });

  it('o arquivo não grava (disco): a geração fecha como PROVIDER_ERROR, com o custo já no ledger', async () => {
    class BrokenFiles extends SpotBackgroundFilesService {
      override async save(): Promise<never> {
        throw new Error('disco cheio');
      }
    }
    world = await processorWorld({ files: (storage) => new BrokenFiles(storage) });
    const row = world.seed();

    await world.processor.process({ backgroundId: row.id });

    expect(world.rows[0]).toMatchObject({
      status: 'failed',
      failureCode: 'PROVIDER_ERROR',
      actualUsd: 0,
    });
    expect(world.ledger[0].settle).toMatchObject({ result: 'ok' });
  });

  it('o ledger não abre: o provedor não é chamado e a geração fecha como PROVIDER_ERROR', async () => {
    world = await processorWorld({ ledgerOpenFails: true });
    const row = world.seed();

    await world.processor.process({ backgroundId: row.id });

    expect(world.provider.generate).not.toHaveBeenCalled();
    expect(world.rows[0]).toMatchObject({ status: 'failed', failureCode: 'PROVIDER_ERROR' });
  });
});
