import { composeBlock, composeDescriptorFixture } from '../domain/spot-compose-descriptor.testutil';
import type { SpotClipComposed } from '../domain/spot-clip-composed';
import { composedSpotDocument } from '../domain/spot-composed-document.testutil';
import { Cand, job, setup } from './spot-clip.fixture';

process.env.MC_FORMATS = 'spot';

const KEY = '#00B140';
const SAVED = { aspectRatio: '9:16', background: 'plain', side: 'right', checkedByVision: true };

function candidatesOf(round: number, status = 'pending'): Cand[] {
  return [0, 1].map((idx) => ({
    id: `c${idx}`,
    versionId: 'v1',
    round,
    idx,
    status,
    providerRequestId: status === 'pending' ? null : `job-${idx}`,
    engineKey: 'hedra_c3',
    executionId: `e${idx}`,
  }));
}

const composedOfCall = (call: unknown[]) => (call[0] as { composed?: SpotClipComposed }).composed;

const composedDocument = (framing: 'full' | 'edge_cut' = 'full') => {
  const descriptor = composeDescriptorFixture();
  composeBlock(descriptor, 'character').framing = framing;
  return composedSpotDocument(descriptor);
};

describe('SpotClipService no spot composto: ClipContext.composed em todo caminho que gera clipe (62, 1.9)', () => {
  it.each([
    ['primeira rodada', 0],
    ['generate_another (rodada nova)', 1],
  ])(
    '%s: o submit e o poll (onde o ingest roda) recebem { keyColor da entrada, framing do personagem }',
    async (_name, round) => {
      const { service, cand, executionsSvc } = setup({
        candidates: candidatesOf(round),
        document: composedDocument('edge_cut'),
        roundInputs: { keyColor: KEY },
      });

      await service.runRound({ ...job, round });

      const expected = { keyColor: KEY, framing: 'edge_cut' };
      expect(cand.submit.mock.calls.map(composedOfCall)).toEqual([expected, expected]);
      expect(cand.poll.mock.calls.map(composedOfCall)).toEqual([expected, expected]);
      expect(executionsSvc.patch).toHaveBeenCalledWith(
        'e0',
        expect.objectContaining({
          meta: expect.objectContaining({
            roundInputs: expect.objectContaining({ keyColor: KEY }),
          }),
        }),
      );
    },
  );

  it('reentrega (entrada e URLs já guardadas): a cor-chave vem da execução, a entrada não é refeita e o poll leva o composed', async () => {
    const { service, cand, inputs } = setup({
      candidates: candidatesOf(0, 'generating'),
      uploads: true,
      document: composedDocument(),
      executionMeta: { roundInputs: { ...SAVED, keyColor: KEY } },
    });

    await service.runRound(job);

    expect(inputs.build).not.toHaveBeenCalled();
    expect(cand.poll.mock.calls.map(composedOfCall)).toEqual([
      { keyColor: KEY, framing: 'full' },
      { keyColor: KEY, framing: 'full' },
    ]);
  });

  it('reentrega na hora do submit (URLs e entrada guardadas, candidato ainda pendente): o submit já leva o composed', async () => {
    const { service, cand } = setup({
      candidates: candidatesOf(0),
      uploads: true,
      document: composedDocument(),
      executionMeta: { roundInputs: { ...SAVED, keyColor: KEY } },
    });

    await service.runRound(job);

    expect(cand.submit.mock.calls.map(composedOfCall)).toEqual([
      { keyColor: KEY, framing: 'full' },
      { keyColor: KEY, framing: 'full' },
    ]);
  });

  it('modos atuais: nenhum contexto leva composed e a entrada guardada não tem keyColor', async () => {
    const { service, cand, executionsSvc } = setup();

    await service.runRound(job);

    for (const [ctx] of [...cand.submit.mock.calls, ...cand.poll.mock.calls]) {
      expect(ctx).not.toHaveProperty('composed', expect.anything());
    }
    const saved = executionsSvc.patch.mock.calls[0][1] as { meta: { roundInputs: object } };
    expect(saved.meta.roundInputs).not.toHaveProperty('keyColor');
  });
});
