import { randomUUID } from 'crypto';
import { composeDescriptorFixture } from '../domain/spot-compose-descriptor.testutil';
import { composeConfigFixture } from '../domain/spot-compose-rules.testutil';
import type { CreateSpotComposeDraftDto } from '../dto/spot-compose-draft.dto';
import { asDescriptorDto } from '../dto/spot-compose-dto.testutil';
import { saveBody, validateBody, worldWithDraft } from './spot-compose-draft-save.testutil';
import { USER } from './spot-compose-draft.testutil';
import { composeAssessmentView, composeDraftView } from './spot-compose-draft-view';

const CEILING = 'SPOT_TIER_CEILING_EXCEEDED';
const codes = (issues: Array<{ code: string }>) => issues.map((issue) => issue.code);

/** As quatro respostas do rascunho (criar, ler, salvar e validar), montadas como o controller as monta. */
async function fourResponses(config: ReturnType<typeof composeConfigFixture>) {
  const { service, saver, id } = await worldWithDraft();
  const created = await service.create(
    USER,
    {
      creationKey: randomUUID(),
      document: asDescriptorDto(composeDescriptorFixture()),
    } as CreateSpotComposeDraftDto,
    config,
  );
  const read = await service.get(USER, id, config);
  const { replayed: _replayed, ...saved } = await saver.save(USER, id, saveBody(), config);
  const validated = await service.validate(USER, validateBody(), config);
  return [
    composeDraftView(created.state, config),
    composeDraftView(read, config),
    composeDraftView(saved, config),
    composeAssessmentView(validated, config),
  ];
}

describe('video e pendência do teto nas quatro respostas do rascunho (62)', () => {
  it('rascunho de 26 s no Econômico: video com 2,64 e nenhuma pendência do teto nas quatro respostas', async () => {
    for (const response of await fourResponses(composeConfigFixture())) {
      expect(response.video).toEqual({
        estimateUsd: 2.64,
        durationS: 26,
        takes: 2,
        ceilingUsd: 3,
        unavailableReason: null,
      });
      expect(codes(response.issues)).not.toContain(CEILING);
      expect(response.canCreate).toBe(true);
    }
  });

  it('teto abaixo da estimativa: as quatro respostas trazem a pendência, a estimativa e canCreate falso', async () => {
    const config = composeConfigFixture({ tierCeilingUsd: { economico: 2, premium: 7 } });
    for (const response of await fourResponses(config)) {
      expect(codes(response.issues)).toEqual([CEILING]);
      expect(response.canCreate).toBe(false);
      expect(response.video).toMatchObject({ estimateUsd: 2.64, ceilingUsd: 2 });
    }
  });
});
